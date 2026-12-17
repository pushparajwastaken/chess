"use client";

import type { Move } from "chess.js";
import { useEffect, useRef } from "react";
import { IconButton } from "@/components/ui/Button";
import { ChevronLeftIcon, ChevronRightIcon, ChevronsLeftIcon, ChevronsRightIcon } from "@/components/ui/icons";

interface MoveHistoryProps {
  moves: Move[];
  /** Ply currently shown on the board (0 = start). */
  shownPly: number;
  /** Optimistic move awaiting server confirmation. */
  pending?: Move | null;
  onSelect: (ply: number | null) => void;
  layout?: "list" | "strip";
}

/** SAN move list; clicking a move previews that position without touching the live game. */
export function MoveHistory({ moves, shownPly, pending, onSelect, layout = "list" }: MoveHistoryProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const live = moves.length;
  const atLive = shownPly >= live;

  useEffect(() => {
    const el = scrollRef.current?.querySelector<HTMLElement>("[data-current='true']");
    el?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [shownPly, live, pending]);

  const nav = (
    <div className="flex items-center justify-between gap-1">
      <IconButton label="First move" onClick={() => onSelect(0)} disabled={live === 0 || shownPly === 0}>
        <ChevronsLeftIcon />
      </IconButton>
      <IconButton label="Previous move" onClick={() => onSelect(Math.max(0, shownPly - 1))} disabled={shownPly === 0}>
        <ChevronLeftIcon />
      </IconButton>
      <IconButton label="Next move" onClick={() => onSelect(shownPly + 1)} disabled={atLive}>
        <ChevronRightIcon />
      </IconButton>
      <IconButton label="Latest move" onClick={() => onSelect(null)} disabled={atLive}>
        <ChevronsRightIcon />
      </IconButton>
    </div>
  );

  const cell = (m: Move, ply: number, isPending = false) => {
    const current = !isPending && ply === shownPly;
    return (
      <button
        key={ply}
        type="button"
        data-current={current || (isPending && atLive) ? "true" : undefined}
        aria-current={current ? "step" : undefined}
        disabled={isPending}
        onClick={() => onSelect(ply === live ? null : ply)}
        className={`rounded px-2 py-1 text-left font-mono text-[0.84rem] tabular transition-colors duration-150 ${
          current
            ? "bg-brass/18 text-fg"
            : isPending
              ? "text-fg-subtle italic"
              : "text-fg-muted hover:bg-raised hover:text-fg"
        }`}
      >
        {m.san}
        {isPending && <span className="sr-only"> (waiting for server)</span>}
      </button>
    );
  };

  const all = pending ? [...moves, pending] : moves;

  if (layout === "strip") {
    return (
      <div
        ref={scrollRef}
        className="scroll-quiet flex h-10 items-center gap-0.5 overflow-x-auto px-3"
        aria-label="Moves"
      >
        {all.length === 0 && <span className="text-caption text-fg-subtle">No moves yet</span>}
        {all.map((m, i) => (
          <span key={i} className="flex shrink-0 items-center">
            {i % 2 === 0 && <span className="pl-1 pr-0.5 font-mono text-caption text-fg-subtle tabular">{i / 2 + 1}.</span>}
            {cell(m, i + 1, !!pending && i === moves.length)}
          </span>
        ))}
      </div>
    );
  }

  const rows: { n: number; w?: Move; b?: Move }[] = [];
  for (let i = 0; i < all.length; i += 2) rows.push({ n: i / 2 + 1, w: all[i], b: all[i + 1] });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={scrollRef} className="scroll-quiet min-h-0 flex-1 overflow-y-auto px-2 py-2" aria-label="Moves">
        {rows.length === 0 ? (
          <p className="px-2 py-6 text-center text-caption text-fg-subtle">Moves will appear here.</p>
        ) : (
          <ol className="grid grid-cols-[2.25rem_1fr_1fr] gap-y-0.5">
            {rows.map((r) => (
              <li key={r.n} className="contents">
                <span className="py-1 pl-2 font-mono text-[0.8rem] text-fg-subtle tabular">{r.n}.</span>
                {r.w ? cell(r.w, 2 * r.n - 1, !!pending && 2 * r.n - 1 === live + 1) : <span />}
                {r.b ? cell(r.b, 2 * r.n, !!pending && 2 * r.n === live + 1) : <span />}
              </li>
            ))}
          </ol>
        )}
      </div>
      <div className="border-t border-line px-2 py-1.5">{nav}</div>
    </div>
  );
}

export function MoveNav({ shownPly, live, onSelect }: { shownPly: number; live: number; onSelect: (ply: number | null) => void }) {
  const atLive = shownPly >= live;
  return (
    <>
      <IconButton label="Previous move" onClick={() => onSelect(Math.max(0, shownPly - 1))} disabled={shownPly === 0}>
        <ChevronLeftIcon />
      </IconButton>
      <IconButton label="Next move" onClick={() => onSelect(shownPly + 1)} disabled={atLive}>
        <ChevronRightIcon />
      </IconButton>
    </>
  );
}
