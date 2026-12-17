import { describe, expect, test } from "bun:test";
import * as server from "../../../backend1/protocol";
import type {
  ClientMessage as ServerSideClientMessage,
  ErrorCode as ServerErrorCode,
  Reason as ServerReason,
  ServerMessage as SentMessage,
} from "../../../backend1/protocol";
import {
  CLOSE_REPLACED,
  parseServerMessage,
  type ClientMessage,
  type ErrorCode,
  type Reason,
  type ServerMessage,
} from "./protocol";

// Compile-time contract: `bun run typecheck` fails here if the two sides drift.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const contract: [
  Same<Reason, ServerReason>,
  Same<ErrorCode, ServerErrorCode>,
  Same<ClientMessage, ServerSideClientMessage>,
  Same<ServerMessage["type"], SentMessage["type"]>,
] = [true, true, true, true];

const REASONS: Record<ServerReason, true> = {
  checkmate: true,
  stalemate: true,
  threefold: true,
  insufficient: true,
  fifty_move: true,
  resign: true,
  agreement: true,
  abandon: true,
  timeout: true,
};
const ERROR_CODES: Record<ServerErrorCode, true> = {
  bad_message: true,
  illegal_move: true,
  not_your_turn: true,
  no_game: true,
  already_seeking: true,
  already_playing: true,
  resume_failed: true,
  invite_not_found: true,
};

const samples: { [T in SentMessage["type"]]: Extract<SentMessage, { type: T }>[] } = {
  init_game: [{ type: "init_game", payload: { color: "black", token: "abc" } }],
  invite: [{ type: "invite", payload: { code: "abcd2345", token: "abc", host: true } }],
  move: [
    { type: "move", payload: { from: "e2", to: "e4" } },
    { type: "move", payload: { from: "e7", to: "e8", promotion: "n" } },
  ],
  game_over: [
    ...(Object.keys(REASONS) as ServerReason[]).map((reason) => ({
      type: "game_over" as const,
      payload: { result: "draw" as const, reason },
    })),
  ],
  state: [
    { type: "state", payload: { color: "white", moves: [], opponentConnected: true, drawOfferFrom: null } },
    {
      type: "state",
      payload: {
        color: "black",
        moves: [
          { from: "e2", to: "e4" },
          { from: "e7", to: "e8", promotion: "q" },
        ],
        opponentConnected: false,
        drawOfferFrom: "white",
      },
    },
  ],
  clock: [
    { type: "clock", payload: { white: 600_000, black: 0, running: "white" } },
    { type: "clock", payload: { white: 1, black: 2, running: null } },
  ],
  opponent_status: [
    { type: "opponent_status", payload: { connected: true } },
    { type: "opponent_status", payload: { connected: false, graceMs: 30_000 } },
  ],
  draw_offered: [{ type: "draw_offered", payload: { by: "white" } }],
  draw_declined: [{ type: "draw_declined" }],
  pong: [{ type: "pong" }],
  error: (Object.keys(ERROR_CODES) as ServerErrorCode[]).map((code) => ({
    type: "error" as const,
    payload: { code, message: "text" },
  })),
};

const parse = (value: unknown) => parseServerMessage(JSON.stringify(value));

describe("contract with backend1/protocol.ts", () => {
  test("types match", () => expect(contract).toEqual([true, true, true, true]));

  test.each(Object.values(samples).flat().map((m) => [JSON.stringify(m), m] as const))("parses %s", (raw, message) => {
    expect(parseServerMessage(raw)).toEqual(message);
  });

  test("a decisive result keeps its reason and drops the repeated winner", () => {
    expect(parse({ type: "game_over", payload: { result: "white", reason: "checkmate", winner: "white" } })).toEqual({
      type: "game_over",
      payload: { result: "white", reason: "checkmate" },
    });
  });

  test("the server accepts every message this client sends", () => {
    const sent: { [T in ClientMessage["type"]]: Extract<ClientMessage, { type: T }> } = {
      init_game: { type: "init_game" },
      cancel_seek: { type: "cancel_seek" },
      create_invite: { type: "create_invite" },
      join_invite: { type: "join_invite", payload: { code: "abcd2345" } },
      resign: { type: "resign" },
      offer_draw: { type: "offer_draw" },
      accept_draw: { type: "accept_draw", payload: { ply: 0 } },
      decline_draw: { type: "decline_draw", payload: { ply: 12 } },
      ping: { type: "ping" },
      move: { type: "move", payload: { move: { from: "a7", to: "a8", promotion: "q" } } },
      resume: { type: "resume", payload: { token: "abc" } },
    };
    for (const message of Object.values(sent)) {
      expect(server.parseClientMessage(JSON.stringify(message))).toEqual(message);
    }
  });

  test("close code matches", () => expect(CLOSE_REPLACED).toBe(server.CLOSE_REPLACED));
});

describe("older backend", () => {
  test("game_over with only a winner", () => {
    expect(parse({ type: "game_over", payload: { winner: "black" } })).toEqual({
      type: "game_over",
      payload: { result: "black", reason: null },
    });
  });
  test("init_game without a token", () => {
    expect(parse({ type: "init_game", payload: { color: "white" } })).toEqual({
      type: "init_game",
      payload: { color: "white" },
    });
  });
  test("error without a code", () => {
    expect(parse({ type: "error", payload: { message: "Invalid JSON" } })).toEqual({
      type: "error",
      payload: { code: null, message: "Invalid JSON" },
    });
  });
});

describe("malformed frames", () => {
  test.each([
    "{",
    "null",
    "[]",
    "42",
    '{"type":"unknown"}',
    '{"type":"init_game"}',
    '{"type":"init_game","payload":{"color":"red"}}',
    '{"type":"move","payload":{"from":"e2","to":"e9"}}',
    '{"type":"game_over","payload":{}}',
    '{"type":"state"}',
    '{"type":"state","payload":{"color":"white","opponentConnected":true,"drawOfferFrom":null}}',
    '{"type":"state","payload":{"color":"white","moves":["e4"],"opponentConnected":true,"drawOfferFrom":null}}',
    '{"type":"opponent_status","payload":{}}',
    '{"type":"draw_offered"}',
    '{"type":"invite","payload":{"code":"abcd2345","host":true}}',
    '{"type":"clock"}',
    '{"type":"clock","payload":{"white":"600","black":600,"running":"white"}}',
    '{"type":"clock","payload":{"white":-1,"black":600,"running":"white"}}',
  ])("rejects %s", (raw) => expect(parseServerMessage(raw)).toBeNull());

  test("rejects non-text frames", () => expect(parseServerMessage(new ArrayBuffer(2))).toBeNull());

  test("an unknown reason or bad grace time is dropped, not the message", () => {
    expect(parse({ type: "game_over", payload: { result: "draw", reason: "boredom" } })).toEqual({
      type: "game_over",
      payload: { result: "draw", reason: null },
    });
    expect(parse({ type: "opponent_status", payload: { connected: false, graceMs: "soon" } })).toEqual({
      type: "opponent_status",
      payload: { connected: false },
    });
  });
});
