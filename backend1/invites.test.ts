import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import { GameManager } from "./GameManager.ts";
import { MAX_IDLE_INVITES } from "./invites.ts";
import { CLOSE_REPLACED, INVITE_IDLE_MS, parseClientMessage, type ClientMessage } from "./protocol.ts";
import { FakeConn } from "./testConn.ts";

let manager: GameManager;

beforeEach(() => {
  jest.useFakeTimers();
  manager = new GameManager();
});
afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

const send = (conn: FakeConn, message: ClientMessage) => manager.receive(conn, JSON.stringify(message));
const join = (code: string, conn = new FakeConn()) => {
  send(conn, { type: "join_invite", payload: { code } });
  return conn;
};
const resume = (token: string, conn = new FakeConn()) => {
  send(conn, { type: "resume", payload: { token } });
  return conn;
};
const inviteOf = (conn: FakeConn) => conn.payloads("invite").at(-1)!;
const startOf = (conn: FakeConn) => conn.payloads("init_game").at(-1);

function invite() {
  const host = new FakeConn();
  send(host, { type: "create_invite" });
  const { code, token } = inviteOf(host);
  return { host, code, token };
}

test("the host gets a code and a private token", () => {
  const { host, code, token } = invite();
  expect(host.messages).toEqual([{ type: "invite", payload: { code, token, host: true } }]);
  expect(code).toMatch(/^[a-z2-9]{8}$/);
  expect(invite().code).not.toBe(code);
});

describe("joining", () => {
  test("starts a game, with the player who just arrived as White", () => {
    const { host, code, token } = invite();
    const guest = join(code);
    expect(startOf(host)).toEqual({ color: "black", token });
    expect(startOf(guest)).toEqual({ color: "white", token: inviteOf(guest).token });
    send(guest, { type: "move", payload: { move: { from: "e2", to: "e4" } } });
    expect(host.payloads("move")).toEqual([{ from: "e2", to: "e4" }]);
  });

  test("a link works once", () => {
    const { code } = invite();
    join(code);
    expect(join(code).errors()).toEqual(["invite_not_found"]);
  });

  test("an unknown code is refused, and the player can still search", () => {
    const conn = join("aaaaaaaa");
    expect(conn.errors()).toEqual(["invite_not_found"]);
    send(conn, { type: "init_game" });
    expect(conn.messages).toHaveLength(1);
  });

  test.each([undefined, 5, "", "abc", "ABCDEFGH", "abcdefgh\n", "abcdefghj"])("code %p is malformed", (code) => {
    expect(parseClientMessage(JSON.stringify({ type: "join_invite", payload: { code } }))).toBeNull();
  });
});

describe("public matchmaking is separate", () => {
  test("a host is never paired with a searching stranger", () => {
    const { host } = invite();
    const stranger = new FakeConn();
    send(stranger, { type: "init_game" });
    expect(startOf(host)).toBeUndefined();
    expect(startOf(stranger)).toBeUndefined();
  });

  test("one wait at a time, and none during a game", () => {
    const { host, code } = invite();
    send(host, { type: "init_game" });
    send(host, { type: "create_invite" });
    join(code, host);
    expect(host.errors()).toEqual(["already_seeking", "already_seeking", "already_seeking"]);

    const seeker = new FakeConn();
    send(seeker, { type: "init_game" });
    join(code, seeker);
    expect(seeker.errors()).toEqual(["already_seeking"]);

    const guest = join(code);
    send(guest, { type: "create_invite" });
    expect(guest.errors()).toEqual(["already_playing"]);
  });
});

describe("cancelling", () => {
  test("by the host ends the invite", () => {
    const { host, code, token } = invite();
    send(host, { type: "cancel_seek" });
    expect(join(code).errors()).toEqual(["invite_not_found"]);
    expect(resume(token).errors()).toEqual(["resume_failed"]);
    send(host, { type: "create_invite" });
    expect(host.errors()).toEqual([]);
  });

  test("by the host also ends it for a guest who dropped", () => {
    const { host, code, token } = invite();
    manager.disconnect(host);
    const guest = join(code);
    manager.disconnect(guest);
    send(resume(token), { type: "cancel_seek" });
    expect(resume(inviteOf(guest).token).errors()).toEqual(["resume_failed"]);
  });

  test("by a waiting guest leaves the invite open", () => {
    const { host, code, token } = invite();
    manager.disconnect(host);
    send(join(code), { type: "cancel_seek" });
    const back = resume(token);
    expect(startOf(back)).toBeUndefined();
    expect(startOf(join(code))?.color).toBe("white");
  });
});

describe("the host disconnects", () => {
  test("and returns to the same invite", () => {
    const { host, code, token } = invite();
    manager.disconnect(host);
    const back = resume(token);
    expect(back.messages).toEqual([{ type: "invite", payload: { code, token, host: true } }]);
    join(code);
    expect(startOf(back)?.token).toBe(token);
  });

  test("a guest who joins meanwhile waits, and the game starts on the return", () => {
    const { host, code, token } = invite();
    manager.disconnect(host);
    const guest = join(code);
    expect(inviteOf(guest)).toMatchObject({ code, host: false });
    expect(startOf(guest)).toBeUndefined();
    const back = resume(token);
    expect(startOf(back)?.color).toBe("white");
    expect(startOf(guest)?.color).toBe("black");
  });

  test("a waiting guest can drop and come back too", () => {
    const { host, code, token } = invite();
    manager.disconnect(host);
    const guest = join(code);
    manager.disconnect(guest);
    expect(startOf(resume(token))).toBeUndefined();
    expect(startOf(resume(inviteOf(guest).token))?.color).toBe("white");
  });

  test("a guest opening the link again replaces their first visit", () => {
    const { host, code, token } = invite();
    manager.disconnect(host);
    const first = join(code);
    const second = join(code);
    expect(first.errors()).toEqual(["invite_not_found"]);
    const back = resume(token);
    expect(startOf(second)).toBeDefined();
    expect(startOf(first)).toBeUndefined();
    expect(startOf(back)).toBeDefined();
  });

  test("before the server notices: the same token opens the game that started", () => {
    const { host, code, token } = invite();
    join(code);
    const back = resume(token);
    expect(host.closeCode).toBe(CLOSE_REPLACED);
    expect(back.payloads("state")).toMatchObject([{ color: "black", opponentConnected: true }]);
  });

  test("a connection that moves on to another game stops waiting", () => {
    const { host, code } = invite();
    const other = invite();
    const guest = join(other.code);
    manager.disconnect(guest);
    resume(inviteOf(guest).token, host);
    expect(host.payloads("state")).toHaveLength(1);
    expect(inviteOf(join(code)).host).toBe(false);
    expect(startOf(host)).toBeUndefined();
  });

  test("resuming on the same connection only repeats the invite", () => {
    const { host, token } = invite();
    resume(token, host);
    expect(host.payloads("invite")).toHaveLength(2);
    expect(host.closeCode).toBeUndefined();
  });

  test("or opens a second tab, which takes over", () => {
    const { host, code, token } = invite();
    host.close = (closeCode?: number) => {
      host.closeCode = closeCode;
      manager.disconnect(host);
    };
    const tab = resume(token);
    expect(host.closeCode).toBe(CLOSE_REPLACED);
    expect(jest.getTimerCount()).toBe(0);
    join(code);
    expect(startOf(tab)).toBeDefined();
    expect(startOf(host)).toBeUndefined();
  });
});

describe("expiry", () => {
  test("only counts time with nobody connected", () => {
    const { host, code, token } = invite();
    jest.advanceTimersByTime(INVITE_IDLE_MS * 3);
    manager.disconnect(host);
    jest.advanceTimersByTime(INVITE_IDLE_MS - 1);
    const back = resume(token);
    expect(inviteOf(back).code).toBe(code);
    manager.disconnect(back);
    jest.advanceTimersByTime(INVITE_IDLE_MS);
    expect(resume(token).errors()).toEqual(["resume_failed"]);
    expect(join(code).errors()).toEqual(["invite_not_found"]);
    expect(jest.getTimerCount()).toBe(0);
  });

  test("abandoned invites are capped, oldest first, and open ones are kept", () => {
    const open = invite();
    const oldest = invite();
    manager.disconnect(oldest.host);
    const newer = invite();
    manager.disconnect(newer.host);
    for (let i = 0; i < MAX_IDLE_INVITES - 1; i++) manager.disconnect(invite().host);
    expect(join(oldest.code).errors()).toEqual(["invite_not_found"]);
    expect(inviteOf(join(newer.code)).code).toBe(newer.code);
    expect(startOf(join(open.code))).toBeDefined();
  });
});
