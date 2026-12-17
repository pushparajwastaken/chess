import { describe, expect, test } from "bun:test";
import type { Outcome } from "@/lib/gameModel";
import { summarizeResult } from "./GameResult";

const DECISIVE: [Outcome["reason"], string, string][] = [
  ["checkmate", "You won by checkmate.", "White won by checkmate."],
  ["resign", "Your opponent resigned.", "You resigned."],
  ["abandon", "Your opponent left the game.", "You were away for too long."],
  ["timeout", "Your opponent ran out of time.", "You ran out of time."],
  [null, "You won the game.", "White won the game."],
];

describe("summarizeResult", () => {
  test.each(DECISIVE)("decisive: %p", (reason, win, loss) => {
    const outcome: Outcome = { result: "white", reason };
    expect(summarizeResult(outcome, "w")).toEqual({ tone: "win", title: "Victory", detail: win });
    expect(summarizeResult(outcome, "b")).toEqual({ tone: "loss", title: "Defeat", detail: loss });
  });

  test("a black win is mirrored", () => {
    const outcome: Outcome = { result: "black", reason: "checkmate" };
    expect(summarizeResult(outcome, "b").tone).toBe("win");
    expect(summarizeResult(outcome, "w").detail).toBe("Black won by checkmate.");
  });

  test.each([
    ["stalemate", "Draw by stalemate."],
    ["threefold", "Draw by threefold repetition."],
    ["insufficient", "Draw by insufficient material."],
    ["fifty_move", "Draw by the fifty-move rule."],
    ["agreement", "Draw by agreement."],
    ["timeout", "Draw by timeout: the player with time left could not have checkmated."],
    [null, "The game was drawn."],
  ] as const)("draw: %p", (reason, detail) => {
    for (const color of ["w", "b", null] as const) {
      expect(summarizeResult({ result: "draw", reason }, color)).toEqual({ tone: "draw", title: "Draw", detail });
    }
  });

  test("neutral wording when the player's colour is unknown", () => {
    expect(summarizeResult({ result: "white", reason: "resign" }, null)).toEqual({
      tone: "neutral",
      title: "White wins",
      detail: "White won by resignation.",
    });
  });
});
