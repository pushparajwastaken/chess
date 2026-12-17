"use client";

import type { Color } from "chess.js";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { TIME_CONTROL } from "@/lib/gameClock";
import type { Outcome } from "@/lib/gameModel";
import type { Reason } from "@/lib/protocol";

export type ResultTone = "win" | "loss" | "draw" | "neutral";

export interface ResultSummary {
  tone: ResultTone;
  title: string;
  detail: string;
}

const DRAW_BY: Partial<Record<Reason, string>> = {
  stalemate: "stalemate",
  threefold: "threefold repetition",
  insufficient: "insufficient material",
  fifty_move: "the fifty-move rule",
  agreement: "agreement",
  timeout: "timeout: the player with time left could not have checkmated",
};

const WON_BY: Partial<Record<Reason, string>> = {
  checkmate: "won by checkmate",
  resign: "won by resignation",
  abandon: "won because the other player left",
  timeout: "won on time",
};

/** Turn the server's result into presentation copy. The result itself is never second-guessed. */
export function summarizeResult({ result, reason }: Outcome, playerColor: Color | null): ResultSummary {
  if (result === "draw") {
    const by = reason && DRAW_BY[reason];
    return { tone: "draw", title: "Draw", detail: by ? `Draw by ${by}.` : "The game was drawn." };
  }

  const winner = result === "white" ? "White" : "Black";
  const wonBy = (reason && WON_BY[reason]) ?? "won the game";
  if (playerColor === null) return { tone: "neutral", title: `${winner} wins`, detail: `${winner} ${wonBy}.` };

  if (playerColor === (result === "white" ? "w" : "b")) {
    const detail =
      reason === "resign"
        ? "Your opponent resigned."
        : reason === "abandon"
          ? "Your opponent left the game."
          : reason === "timeout"
            ? "Your opponent ran out of time."
            : `You ${wonBy}.`;
    return { tone: "win", title: "Victory", detail };
  }
  const detail =
    reason === "resign"
      ? "You resigned."
      : reason === "abandon"
        ? "You were away for too long."
        : reason === "timeout"
          ? "You ran out of time."
          : `${winner} ${wonBy}.`;
  return { tone: "loss", title: "Defeat", detail };
}

const TONE_STYLE: Record<ResultTone, { accent: string; glyph: string }> = {
  win: { accent: "text-brass", glyph: "♔" },
  loss: { accent: "text-fg-muted", glyph: "♚" },
  draw: { accent: "text-fg", glyph: "½" },
  neutral: { accent: "text-fg", glyph: "◆" },
};

interface GameResultProps {
  open: boolean;
  summary: ResultSummary;
  moveCount: number;
  onClose: () => void;
  onNewGame: () => void;
}

export function GameResult({ open, summary, moveCount, onClose, onNewGame }: GameResultProps) {
  const style = TONE_STYLE[summary.tone];
  return (
    <Modal open={open} onClose={onClose} labelledBy="game-result-title">
      <div className="relative overflow-hidden p-7 text-center">
        {summary.tone === "win" && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 -top-24 mx-auto h-48 w-48 rounded-full bg-brass/20 blur-3xl"
          />
        )}
        <div aria-hidden className={`relative mb-3 font-display text-[2.5rem] leading-none ${style.accent}`}>
          {style.glyph}
        </div>
        <h2 id="game-result-title" className={`relative font-display text-display-lg font-medium ${style.accent}`}>
          {summary.title}
        </h2>
        <p className="relative mt-2 text-label text-fg-muted">{summary.detail}</p>
        <p className="relative mt-1 text-caption text-fg-subtle">
          {Math.ceil(moveCount / 2)} {Math.ceil(moveCount / 2) === 1 ? "move" : "moves"} · Casual · {TIME_CONTROL}
        </p>

        <div className="relative mt-6 grid gap-2">
          <Button variant="primary" size="lg" onClick={onNewGame} autoFocus>
            New game
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={onClose}>
              View board
            </Button>
            <ButtonLink href="/" variant="ghost">
              Home
            </ButtonLink>
          </div>
        </div>
      </div>
    </Modal>
  );
}
