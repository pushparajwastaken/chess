import { describe, expect, test } from "bun:test";
import { createGameSession } from "./gameSession";
import { inviteFrom, inviteUrl } from "./inviteLink";
import type { SessionNotice } from "./sessionLogic";
import { FakeClock, fakeNetwork } from "./testSocket";

const STATE = {
  type: "state",
  payload: { color: "white", moves: [{ from: "e2", to: "e4" }], opponentConnected: true, drawOfferFrom: null },
};

function setup(storedToken: string | null = null) {
  const clock = new FakeClock();
  const net = fakeNetwork();
  const notices: SessionNotice["kind"][] = [];
  let token = storedToken;
  const session = createGameSession({
    url: "ws://test",
    createSocket: net.createSocket,
    clock,
    token: { load: () => token, save: (t) => void (token = t), clear: () => void (token = null) },
  });
  session.setNoticeHandler((n) => notices.push(n.kind));
  session.start();
  return {
    clock,
    net,
    notices,
    session,
    token: () => token,
    state: () => session.getSnapshot().state,
    connection: () => session.getSnapshot().connection,
  };
}

function inGame(color: "white" | "black" = "white") {
  const t = setup();
  t.net.latest.serverOpens();
  t.session.findGame();
  t.net.latest.serverSends({ type: "init_game", payload: { color, token: "t" } });
  return t;
}

describe("the 5 s move timeout", () => {
  test("takes the move back, reconnects and resumes; the move stands if the server has it", () => {
    const t = inGame();
    t.session.makeMove("e2", "e4");
    t.clock.advance(4_999);
    expect(t.state().pending?.move.san).toBe("e4");
    t.clock.advance(1);
    expect(t.state()).toMatchObject({ pending: null, awaitingState: true });
    expect(t.notices).toContain("move-unconfirmed");
    expect(t.net.sockets).toHaveLength(2);

    t.net.latest.serverOpens();
    expect(t.net.latest.sent).toEqual([{ type: "resume", payload: { token: "t" } }]);
    t.net.latest.serverSends(STATE);
    expect(t.state().moves.map((m) => m.san)).toEqual(["e4"]);
    expect(t.state().awaitingState).toBe(false);
  });

  test("a confirmed move stops the timer", () => {
    const t = inGame();
    t.session.makeMove("e2", "e4");
    t.net.latest.serverSends({ type: "move", payload: { from: "e2", to: "e4" } });
    t.clock.advance(6_000);
    expect(t.net.sockets).toHaveLength(1);
    expect(t.notices).not.toContain("move-unconfirmed");
  });

  test("a rejected move does not time out the next one early", () => {
    const t = inGame();
    t.session.makeMove("e2", "e4");
    t.clock.advance(4_000);
    t.net.latest.serverSends({ type: "error", payload: { code: "illegal_move", message: "" } });
    t.session.makeMove("d2", "d4");
    t.clock.advance(4_000);
    expect(t.state().pending?.move.san).toBe("d4");
  });
});

describe("dropped connections", () => {
  test("a silent link during the opponent's turn leads to a resume", () => {
    const t = inGame("black");
    t.clock.advance(20_000);
    expect(t.connection()).toBe("reconnecting");
    expect(t.state()).toMatchObject({ phase: "playing", awaitingState: true });
    t.clock.advance(1_000);
    t.net.latest.serverOpens();
    expect(t.net.latest.sentTypes()).toEqual(["resume"]);
  });

  test("a silent link ends a search", () => {
    const t = setup();
    t.net.latest.serverOpens();
    t.session.findGame();
    t.clock.advance(20_000);
    expect(t.state().phase).toBe("idle");
    expect(t.notices).toEqual(["connection-lost-searching"]);
  });

  test("4001 keeps the token and waits for Play here instead", () => {
    const t = inGame();
    t.net.latest.serverCloses(4001);
    t.clock.advance(120_000);
    expect(t.connection()).toBe("replaced");
    expect(t.net.sockets).toHaveLength(1);
    expect(t.token()).toBe("t");
    t.session.retryConnection();
    t.net.latest.serverOpens();
    expect(t.net.latest.sentTypes()).toEqual(["resume"]);
  });

  test("a resume without an answer is flagged after 10 s", () => {
    const t = setup("t");
    t.net.latest.serverOpens();
    t.clock.advance(9_999);
    expect(t.state().resumeStalled).toBe(false);
    t.clock.advance(1);
    expect(t.state().resumeStalled).toBe(true);
  });
});

describe("invites", () => {
  const CODE = "abcd2345";
  const open = { type: "invite", payload: { code: CODE, token: "i", host: true } };
  const gone = { type: "error", payload: { code: "invite_not_found", message: "" } };

  function hosting() {
    const t = setup();
    t.net.latest.serverOpens();
    t.session.createInvite();
    t.net.latest.serverSends(open);
    return t;
  }

  test("the host waits with a code, and the game replaces the invite", () => {
    const t = setup();
    t.net.latest.serverOpens();
    t.session.createInvite();
    expect(t.state()).toMatchObject({ phase: "searching", invite: { code: null, host: true } });
    t.net.latest.serverSends(open);
    expect(t.state().invite).toEqual({ code: CODE, host: true });
    expect(t.token()).toBe("i");
    t.net.latest.serverSends({ type: "init_game", payload: { color: "black", token: "i" } });
    expect(t.state()).toMatchObject({ phase: "playing", color: "b", invite: null });
  });

  test.each([false, true])("a dropped host resumes (friend joined meanwhile: %p)", (joined) => {
    const t = hosting();
    t.net.latest.serverCloses();
    expect(t.state()).toMatchObject({ phase: "searching", awaitingState: true, invite: { code: CODE } });
    expect(t.notices).toEqual([]);
    t.clock.advance(1_000);
    t.net.latest.serverOpens();
    expect(t.net.latest.sent).toEqual([{ type: "resume", payload: { token: "i" } }]);
    t.net.latest.serverSends(joined ? STATE : open);
    expect(t.state()).toMatchObject({ phase: joined ? "playing" : "searching", awaitingState: false });
  });

  test("a reload finds the invite again", () => {
    const t = setup("i");
    t.net.latest.serverOpens();
    t.net.latest.serverSends(open);
    expect(t.state()).toMatchObject({ phase: "searching", awaitingState: false, invite: { code: CODE, host: true } });
  });

  test("coming back to the page after the retries ran out connects again", () => {
    const t = hosting();
    for (let i = 0; i < 6; i++) {
      t.net.latest.serverCloses();
      t.clock.advance(10_000);
    }
    expect(t.connection()).toBe("offline");
    const before = t.net.sockets.length;
    t.session.checkConnection();
    expect(t.net.sockets).toHaveLength(before + 1);
    t.net.latest.serverOpens();
    expect(t.net.latest.sentTypes()).toEqual(["resume"]);
  });

  test("joining sends the code; a malformed one is refused at once", () => {
    const t = setup();
    t.net.latest.serverOpens();
    t.session.joinInvite("abc");
    expect(t.net.latest.sent).toEqual([]);
    expect(t.notices).toEqual(["invite-gone"]);
    t.session.joinInvite(CODE);
    expect(t.net.latest.sent).toEqual([{ type: "join_invite", payload: { code: CODE } }]);
    expect(t.state().invite).toEqual({ code: CODE, host: false });
  });

  test("an invite that is gone returns to the lobby", () => {
    const t = setup();
    t.net.latest.serverOpens();
    t.session.joinInvite(CODE);
    t.net.latest.serverSends(gone);
    expect(t.state().phase).toBe("idle");
    t.net.latest.serverSends(gone);
    expect(t.notices).toEqual(["invite-gone"]);
  });

  test("cancelling forgets the token, and a late answer does not bring the invite back", () => {
    const t = hosting();
    t.session.cancelSearch();
    expect(t.net.latest.sentTypes()).toEqual(["create_invite", "cancel_seek"]);
    t.net.latest.serverSends(open);
    expect(t.state()).toMatchObject({ phase: "idle", invite: null });
    expect(t.token()).toBeNull();
  });

  test("already_playing repeats the same request on a new connection", () => {
    const t = setup();
    t.net.latest.serverOpens();
    t.session.joinInvite(CODE);
    t.net.latest.serverSends({ type: "error", payload: { code: "already_playing", message: "" } });
    t.net.latest.serverOpens();
    expect(t.net.sockets).toHaveLength(2);
    expect(t.net.latest.sent).toEqual([{ type: "join_invite", payload: { code: CODE } }]);
  });

  test("a public search ignores invite messages", () => {
    const t = setup();
    t.net.latest.serverOpens();
    t.session.findGame();
    t.net.latest.serverSends(open);
    expect(t.state()).toMatchObject({ phase: "searching", invite: null });
    expect(t.token()).toBeNull();
  });
});

test("invite links", () => {
  const url = new URL(inviteUrl("https://chess.test", "abcd2345"));
  expect(url.pathname).toBe("/play");
  expect(inviteFrom(url.search)).toBe("abcd2345");
  expect(inviteFrom("?invite=ABCD2345%20")).toBe("abcd2345");
  expect(inviteFrom("?invite=")).toBe("");
  expect(inviteFrom("?other=1")).toBeNull();
});

describe("start and stop", () => {
  test("a stored token is announced before the socket opens", () => {
    expect(setup("t").state().awaitingState).toBe(true);
  });

  test("mounting twice resumes once, on the socket that stays", () => {
    const t = setup("t");
    t.session.stop();
    t.session.start();
    t.net.latest.serverOpens();
    expect(t.net.sockets.map((s) => s.sentTypes())).toEqual([[], ["resume"]]);
    expect(t.token()).toBe("t");
  });

  test("stop leaves no timers", () => {
    const t = inGame();
    t.session.makeMove("e2", "e4");
    t.session.stop();
    expect(t.clock.pending).toBe(0);
  });

  test("without a server address nothing is opened", () => {
    const session = createGameSession({ url: null });
    session.start();
    expect(session.getSnapshot().connection).toBe("unconfigured");
    session.stop();
  });
});

describe("a game that ended while this player was away", () => {
  test("a reload shows the board and result, and New game uses the same connection", () => {
    const t = setup("t");
    t.net.latest.serverOpens();
    t.net.latest.serverSends(STATE);
    t.net.latest.serverSends({ type: "game_over", payload: { result: "black", reason: "abandon", winner: "black" } });
    expect(t.state()).toMatchObject({ phase: "over", outcome: { result: "black", reason: "abandon" } });
    expect(t.state().moves).toHaveLength(1);
    expect(t.token()).toBeNull();

    t.session.findGame();
    expect(t.state().phase).toBe("searching");
    expect(t.net.sockets).toHaveLength(1);
    expect(t.net.latest.sentTypes()).toEqual(["resume", "init_game"]);
  });
});

describe("draw offers", () => {
  const offeredBy = (by: string) => ({ type: "draw_offered", payload: { by } });

  test("an offer shows only once the server confirms it", () => {
    const t = inGame();
    t.session.offerDraw();
    t.session.offerDraw();
    expect(t.net.latest.sentTypes()).toEqual(["init_game", "offer_draw"]);
    expect(t.state().drawOffer).toBeNull();
    t.net.latest.serverSends(offeredBy("white"));
    expect(t.state().drawOffer).toBe("mine");
  });

  test("an offer that crosses a move stays visible", () => {
    const t = inGame("black");
    t.session.offerDraw();
    t.net.latest.serverSends({ type: "move", payload: { from: "e2", to: "e4" } });
    t.net.latest.serverSends(offeredBy("black"));
    expect(t.state().drawOffer).toBe("mine");
  });

  test("the double-click guard wears off without an answer", () => {
    const t = inGame();
    t.session.offerDraw();
    t.clock.advance(2_000);
    t.session.offerDraw();
    expect(t.net.latest.sentTypes().filter((x) => x === "offer_draw")).toHaveLength(2);
  });

  test("a declined offer can be repeated at once", () => {
    const t = inGame();
    t.session.offerDraw();
    t.net.latest.serverSends(offeredBy("white"));
    t.net.latest.serverSends({ type: "draw_declined" });
    t.session.offerDraw();
    expect(t.net.latest.sentTypes().filter((x) => x === "offer_draw")).toHaveLength(2);
  });

  test("answers carry the number of confirmed moves, not the pending one", () => {
    const t = inGame();
    t.net.latest.serverSends({ type: "move", payload: { from: "e2", to: "e4" } });
    t.net.latest.serverSends({ type: "move", payload: { from: "e7", to: "e5" } });
    t.net.latest.serverSends(offeredBy("black"));
    t.session.makeMove("d2", "d4");
    t.session.acceptDraw();
    expect(t.net.latest.sent.at(-1)).toEqual({ type: "accept_draw", payload: { ply: 2 } });
    expect(t.state().drawOffer).toBe("theirs");
    t.session.declineDraw();
    expect(t.net.latest.sent.at(-1)).toEqual({ type: "decline_draw", payload: { ply: 2 } });
    expect(t.state().drawOffer).toBeNull();
  });

  test("a stale answer ends up showing what the server holds", () => {
    const t = inGame("black");
    t.net.latest.serverSends(offeredBy("white"));
    t.session.declineDraw();
    // White moved and offered again before the answer arrived, so the server ignores it.
    t.net.latest.serverSends({ type: "move", payload: { from: "e2", to: "e4" } });
    expect(t.state().drawOffer).toBeNull();
    t.net.latest.serverSends(offeredBy("white"));
    expect(t.state().drawOffer).toBe("theirs");
  });
});
