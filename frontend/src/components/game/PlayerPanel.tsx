import type { Color, PieceSymbol } from "chess.js";
import { useEffect, useState, type ReactNode } from "react";
import { ChessPiece } from "@/components/chess/ChessPiece";
import type { Clocks } from "@/lib/gameClock";
import { disconnectedLabel } from "@/lib/gameModel";
import { GameClock } from "./GameClock";

/** Counts down to the moment an absent opponent forfeits. Give it a key per deadline. */
export function DisconnectedStatus({ graceEndsAt }: { graceEndsAt: number | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (graceEndsAt === null) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [graceEndsAt]);
  return <span className="tabular text-warning">{disconnectedLabel(graceEndsAt, now)}</span>;
}

interface PlayerPanelProps {
  name: string;
  subtitle: string;
  /** null while no game is assigned yet. */
  color: Color | null;
  isTurn: boolean;
  isYou: boolean;
  /** Opponent pieces this player has captured. */
  captured: PieceSymbol[];
  /** Material lead in pawns (only shown when > 0). */
  advantage: number;
  /** Takes the place of the captured pieces: there is no room beside the clock on a phone. */
  status?: ReactNode;
  /** The running clock marks whose turn it is. Without clocks (older backend) a turn marker does. */
  clocks: Clocks | null;
}

/**
 * Player strip attached above/below the board: avatar initial, name, colour,
 * captured material and the clock.
 */
export function PlayerPanel({
  name,
  subtitle,
  color,
  isTurn,
  isYou,
  captured,
  advantage,
  status,
  clocks,
}: PlayerPanelProps) {
  const capturedColor: Color | null = color === null ? null : color === "w" ? "b" : "w";
  return (
    <div
      className="flex h-[var(--strip-h)] w-full items-center gap-3 px-3 sm:px-0"
      aria-label={`${name}${color ? `, playing ${color === "w" ? "White" : "Black"}` : ""}${isTurn ? ", to move" : ""}`}
    >
      <div
        className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-control font-display text-[1.05rem] font-semibold transition-colors duration-200 ${
          isYou ? "bg-brass/15 text-brass" : "bg-raised text-fg-muted"
        } ${isTurn ? "ring-2 ring-brass ring-offset-2 ring-offset-canvas" : "ring-1 ring-line"}`}
        aria-hidden
      >
        {name.slice(0, 1)}
        {color && (
          <span
            className={`absolute -bottom-1 -right-1 h-3.5 w-3.5 rounded-full border-2 border-canvas ${
              color === "w" ? "bg-[#f3efe6]" : "bg-[#25282d] ring-1 ring-line-strong"
            }`}
          />
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="truncate text-label font-semibold text-fg">{name}</span>
          <span className="truncate text-caption text-fg-subtle">{subtitle}</span>
        </div>
        {status ? (
          <p className="h-4 text-caption leading-4">{status}</p>
        ) : (
          <div
            className="flex h-4 items-center gap-1"
            aria-label={captured.length ? `Captured ${captured.length} pieces` : undefined}
          >
            {capturedColor &&
              captured.map((type, i) => (
                <ChessPiece
                  key={`${type}-${i}`}
                  color={capturedColor}
                  type={type}
                  surface="ui"
                  className={`h-4 w-4 ${i > 0 && captured[i - 1] === type ? "-ml-2" : ""}`}
                />
              ))}
            {advantage > 0 && <span className="ml-1 text-caption font-medium text-fg-muted tabular">+{advantage}</span>}
          </div>
        )}
      </div>

      {isTurn && !clocks && (
        <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-brass/12 px-2.5 py-1 text-caption font-medium text-brass">
          <span className="h-1.5 w-1.5 animate-pulse-soft rounded-full bg-brass" aria-hidden />
          {isYou ? "Your move" : "Thinking"}
        </span>
      )}
      {clocks && color && <GameClock clocks={clocks} color={color === "w" ? "white" : "black"} isYou={isYou} />}
    </div>
  );
}
