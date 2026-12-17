"use client";

import type { Color, Square } from "chess.js";
import { useEffect, useRef } from "react";
import type { PromotionPiece } from "@/lib/protocol";
import { ChessPiece, pieceName } from "./ChessPiece";
import { squareToDisplay } from "./coords";

const CHOICES: PromotionPiece[] = ["q", "n", "r", "b"];

interface PromotionPickerProps {
  square: Square;
  color: Color;
  orientation: Color;
  onPick: (piece: PromotionPiece) => void;
  onCancel: () => void;
}

/** Column of four pieces dropped over the promotion square, Lichess/Chess.com-style ergonomics. */
export function PromotionPicker({ square, color, orientation, onPick, onCancel }: PromotionPickerProps) {
  const firstRef = useRef<HTMLButtonElement>(null);
  const { col, row } = squareToDisplay(square, orientation);
  const fromTop = row === 0;

  useEffect(() => {
    firstRef.current?.focus();
  }, []);

  return (
    <div
      className="absolute inset-0 z-40 animate-fade-in rounded-board bg-canvas/55"
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onCancel();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <div
        role="dialog"
        aria-label="Choose promotion piece"
        className="absolute flex w-[12.5%] flex-col overflow-hidden rounded-control bg-raised shadow-overlay ring-1 ring-line-strong"
        style={{
          left: `${col * 12.5}%`,
          ...(fromTop ? { top: 0 } : { bottom: 0 }),
          flexDirection: fromTop ? "column" : "column-reverse",
        }}
      >
        {CHOICES.map((piece, i) => (
          <button
            key={piece}
            ref={i === 0 ? firstRef : undefined}
            type="button"
            aria-label={`Promote to ${pieceName(color, piece).split(" ")[1]}`}
            onClick={() => onPick(piece)}
            className="group aspect-square w-full p-[8%] transition-colors duration-150 hover:bg-hover focus-visible:bg-hover focus-visible:outline-offset-[-3px]"
          >
            <ChessPiece
              color={color}
              type={piece}
              className="h-full w-full transition-transform duration-150 group-hover:scale-110"
            />
          </button>
        ))}
        <button
          type="button"
          onClick={onCancel}
          className="py-1 text-caption text-fg-muted transition-colors hover:bg-hover hover:text-fg"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
