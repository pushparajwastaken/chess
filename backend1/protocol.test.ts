import { describe, expect, test } from "bun:test";
import { parseClientMessage } from "./protocol.ts";

describe("parseClientMessage", () => {
  test.each([
    "null",
    "[]",
    "42",
    "{",
    "",
    "{}",
    '{"type":"unknown"}',
    '{"type":"__proto__"}',
    '{"type":"move"}',
    '{"type":"move","payload":null}',
    '{"type":"move","payload":{}}',
    '{"type":"move","payload":{"move":null}}',
    '{"type":"move","payload":{"move":"--"}}',
    '{"type":"move","payload":{"move":"e4"}}',
    '{"type":"move","payload":{"move":["e2","e4"]}}',
    '{"type":"move","payload":{"move":{"from":"e2"}}}',
    '{"type":"move","payload":{"move":{"from":"e2","to":"e9"}}}',
    '{"type":"move","payload":{"move":{"from":"e2\\n","to":"e4"}}}',
    '{"type":"move","payload":{"move":{"from":"e7","to":"e8","promotion":"k"}}}',
    '{"type":"move","payload":{"move":{"from":"e7","to":"e8","promotion":null}}}',
    '{"type":"resume"}',
    '{"type":"resume","payload":{"token":""}}',
    '{"type":"resume","payload":{"token":7}}',
    `{"type":"resume","payload":{"token":"${"x".repeat(101)}"}}`,
  ])("rejects %s", (raw) => {
    expect(parseClientMessage(raw)).toBeNull();
  });

  test.each(["accept_draw", "decline_draw"])("%s needs a whole, non-negative ply", (type) => {
    for (const payload of [undefined, null, {}, { ply: -1 }, { ply: 1.5 }, { ply: "1" }, { ply: null }]) {
      expect(parseClientMessage(JSON.stringify({ type, payload }))).toBeNull();
    }
    expect(parseClientMessage(`{"type":"${type}","payload":{"ply":1e999}}`)).toBeNull();
    for (const ply of [0, 37]) {
      expect(parseClientMessage(JSON.stringify({ type, payload: { ply, junk: 1 } }))).toEqual({
        type,
        payload: { ply },
      } as never);
    }
  });

  test.each(["init_game", "cancel_seek", "resign", "offer_draw", "ping"])(
    "accepts %s and drops any payload",
    (type) => {
      expect(parseClientMessage(JSON.stringify({ type, payload: { junk: 1 } }))).toEqual({ type } as never);
    },
  );

  test("drops unknown fields from a move", () => {
    expect(
      parseClientMessage('{"type":"move","payload":{"move":{"from":"e2","to":"e4","junk":"x"}}}'),
    ).toEqual({ type: "move", payload: { move: { from: "e2", to: "e4" } } });
  });

  test("keeps a valid promotion", () => {
    expect(
      parseClientMessage('{"type":"move","payload":{"move":{"from":"e7","to":"e8","promotion":"n"}}}'),
    ).toEqual({ type: "move", payload: { move: { from: "e7", to: "e8", promotion: "n" } } });
  });

  test("accepts a resume token", () => {
    expect(parseClientMessage('{"type":"resume","payload":{"token":"abc","junk":1}}')).toEqual({
      type: "resume",
      payload: { token: "abc" },
    });
  });
});
