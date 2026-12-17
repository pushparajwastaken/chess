"use client";

import { Chess, type Color, type Move, type PieceSymbol, type Square } from "chess.js";
import {
  memo,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { PromotionPiece } from "@/lib/protocol";
import { ChessPiece, pieceName } from "./ChessPiece";
import { displayToSquare, isLightSquare, squareToDisplay } from "./coords";
import { PromotionPicker } from "./PromotionPicker";

/* ---------------------------------------------------------------------------
 * Piece identity tracking — lets pieces glide between squares (incl. castling,
 * en passant, jumps through history) instead of popping in and out.
 * ------------------------------------------------------------------------- */

interface Placed {
  id: string;
  square: Square;
  color: Color;
  type: PieceSymbol;
}

const squareDistance = (a: Square, b: Square) =>
  Math.abs(a.charCodeAt(0) - b.charCodeAt(0)) + Math.abs(Number(a[1]) - Number(b[1]));

function placePieces(fen: string, prev: Placed[] | null, generation: number): Placed[] {
  const next = new Chess(fen)
    .board()
    .flat()
    .filter((p): p is NonNullable<typeof p> => p !== null);

  if (!prev) return next.map((p) => ({ ...p, id: `${p.color}${p.type}-${p.square}` }));

  const unused = new Map(prev.map((p) => [p.id, p]));
  const out: (Placed | null)[] = next.map(() => null);

  next.forEach((p, i) => {
    for (const q of unused.values()) {
      if (q.square === p.square && q.color === p.color && q.type === p.type) {
        unused.delete(q.id);
        out[i] = { ...p, id: q.id };
        return;
      }
    }
  });
  next.forEach((p, i) => {
    if (out[i]) return;
    let best: Placed | null = null;
    for (const q of unused.values()) {
      if (q.color !== p.color || q.type !== p.type) continue;
      if (!best || squareDistance(q.square, p.square) < squareDistance(best.square, p.square)) best = q;
    }
    if (best) unused.delete(best.id);
    out[i] = { ...p, id: best ? best.id : `${p.color}${p.type}-${p.square}-${generation}` };
  });
  return out as Placed[];
}

/* ---------------------------------------------------------------------------
 * Square
 * ------------------------------------------------------------------------- */

interface SquareCellProps {
  square: Square;
  col: number;
  row: number;
  light: boolean;
  label: string;
  focusable: boolean;
  lastMove: boolean;
  selected: boolean;
  check: boolean;
  hint: "none" | "move" | "capture";
  dropTarget: boolean;
  flashKey: number | null;
  ghost: { color: Color; type: PieceSymbol } | null;
  showRank: boolean;
  showFile: boolean;
}

const SquareCell = memo(function SquareCell(p: SquareCellProps) {
  const coordColor = p.light ? "text-sq-dark" : "text-sq-light";
  return (
    <div
      role="gridcell"
      data-square={p.square}
      aria-label={p.label}
      aria-selected={p.selected}
      tabIndex={p.focusable ? 0 : -1}
      className="relative outline-none focus-visible:z-20 focus-visible:shadow-[inset_0_0_0_3px_var(--color-focus)]"
      style={{ gridColumn: p.col + 1, gridRow: p.row + 1 }}
    >
      {p.lastMove && <div className="absolute inset-0 bg-brass/35" />}
      {p.selected && <div className="absolute inset-0 bg-brass/55 transition-opacity duration-150" />}
      {p.check && (
        <div
          className="absolute inset-0 animate-fade-in"
          style={{
            background:
              "radial-gradient(circle, rgb(217 103 91 / 0.95) 0%, rgb(217 103 91 / 0.55) 38%, rgb(217 103 91 / 0) 72%)",
          }}
        />
      )}
      {p.flashKey !== null && (
        <div key={p.flashKey} className="absolute inset-0 bg-danger/50 [animation:fade-in_120ms_reverse_both_380ms]" />
      )}
      {p.ghost && (
        <ChessPiece color={p.ghost.color} type={p.ghost.type} className="absolute inset-[6%] opacity-30" />
      )}
      {p.hint === "move" && (
        <div className="absolute left-1/2 top-1/2 h-[28%] w-[28%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-canvas/30" />
      )}
      {p.hint === "capture" && (
        <div
          className="absolute inset-0"
          style={{ background: "radial-gradient(transparent 0 61%, rgb(14 15 17 / 0.32) 63%)" }}
        />
      )}
      {p.dropTarget && <div className="absolute inset-0 shadow-[inset_0_0_0_4px_rgb(236_234_228_/_0.7)]" />}
      {p.showRank && (
        <span className={`pointer-events-none absolute left-[5%] top-[3%] text-[2.2cqi] font-semibold leading-none ${coordColor}`}>
          {p.square[1]}
        </span>
      )}
      {p.showFile && (
        <span className={`pointer-events-none absolute bottom-[3%] right-[6%] text-[2.2cqi] font-semibold leading-none ${coordColor}`}>
          {p.square[0]}
        </span>
      )}
    </div>
  );
});

/* ---------------------------------------------------------------------------
 * Board
 * ------------------------------------------------------------------------- */

export interface ChessBoardProps {
  fen: string;
  orientation: Color;
  /** True when the user may move right now (their turn, live position, nothing pending). */
  interactive?: boolean;
  /** Colour the user controls (pieces they can pick up). */
  playerColor?: Color | null;
  lastMove?: { from: Square; to: Square } | null;
  checkSquare?: Square | null;
  onMove?: (from: Square, to: Square, promotion?: PromotionPiece) => void;
  /** Why the user's own pieces can't be moved right now; null to ignore the attempt silently. */
  blockedHint?: string | null;
  /** Called with `blockedHint` when the user tries anyway. The caller displays and announces it. */
  onBlocked?: (hint: string) => void;
  showCoordinates?: boolean;
  label?: string;
}

interface DragState {
  from: Square;
  x: number;
  y: number;
  size: number;
}

export function ChessBoard({
  fen,
  orientation,
  interactive = false,
  playerColor = null,
  lastMove = null,
  checkSquare = null,
  onMove,
  blockedHint = null,
  onBlocked,
  showCoordinates = true,
  label = "Chessboard",
}: ChessBoardProps) {
  const readOnly = !onMove;
  const boardRef = useRef<HTMLDivElement>(null);
  const pressRef = useRef<{
    from: Square;
    x0: number;
    y0: number;
    pointerId: number;
    wasSelected: boolean;
    dragging: boolean;
  } | null>(null);

  // Piece identities, re-derived when the position or orientation changes.
  const [tracked, setTracked] = useState(() => ({
    fen,
    orientation,
    generation: 0,
    instant: true,
    pieces: placePieces(fen, null, 0),
  }));
  if (tracked.fen !== fen || tracked.orientation !== orientation) {
    const generation = tracked.generation + 1;
    setTracked({
      fen,
      orientation,
      generation,
      // Flipping the board should not send every piece flying across it.
      instant: tracked.orientation !== orientation,
      pieces: tracked.fen === fen ? tracked.pieces : placePieces(fen, tracked.pieces, generation),
    });
  }

  // A hidden tab draws nothing, so a flip there would be merged with the next
  // move and animated after all. Measuring makes the browser apply it now.
  useLayoutEffect(() => {
    boardRef.current?.getBoundingClientRect();
  }, [orientation]);

  // Selection / promotion are tied to the position they were made in.
  const [sel, setSel] = useState<{ fen: string; square: Square } | null>(null);
  const selected = sel && sel.fen === fen ? sel.square : null;
  const [promo, setPromo] = useState<{ fen: string; from: Square; to: Square } | null>(null);
  // Forget the choice, rather than hide it, or it would reappear when the game is resumed.
  if (promo && !interactive) setPromo(null);
  const activePromo = promo && interactive && promo.fen === fen ? promo : null;

  const [drag, setDrag] = useState<DragState | null>(null);
  const [hover, setHover] = useState<Square | null>(null);
  const [flash, setFlash] = useState<{ from: Square | null; to: Square; n: number } | null>(null);
  const [focusSq, setFocusSq] = useState<Square>(orientation === "w" ? "e2" : "e7");
  const [announcement, setAnnouncement] = useState("");

  const pieceAt = useMemo(() => {
    const map = new Map<Square, Placed>();
    for (const p of tracked.pieces) map.set(p.square, p);
    return map;
  }, [tracked.pieces]);

  const legalMoves = useMemo<Move[]>(
    () => (interactive && !readOnly ? new Chess(fen).moves({ verbose: true }) : []),
    [fen, interactive, readOnly],
  );

  const targets = useMemo(() => {
    const map = new Map<Square, "move" | "capture">();
    if (!selected) return map;
    for (const m of legalMoves) {
      if (m.from === selected) map.set(m.to, m.captured ? "capture" : "move");
    }
    return map;
  }, [legalMoves, selected]);

  const shake = useCallback((from: Square, to: Square) => {
    setFlash((f) => ({ from, to, n: (f?.n ?? 0) + 1 }));
  }, []);

  const signalIllegal = useCallback(
    (from: Square, to: Square) => {
      shake(from, to);
      setAnnouncement("Illegal move");
    },
    [shake],
  );

  const attemptMove = useCallback(
    (from: Square, to: Square) => {
      const candidates = legalMoves.filter((m) => m.from === from && m.to === to);
      if (candidates.length === 0) {
        signalIllegal(from, to);
        setSel(null);
        return;
      }
      if (candidates.some((m) => m.promotion)) {
        setPromo({ fen, from, to });
        return;
      }
      setSel(null);
      onMove?.(from, to);
    },
    [fen, legalMoves, onMove, signalIllegal],
  );

  const isOwn = useCallback(
    (sq: Square) => {
      const piece = pieceAt.get(sq);
      return !!piece && piece.color === playerColor;
    },
    [pieceAt, playerColor],
  );

  /** Shared click / keyboard activation semantics. */
  const activate = useCallback(
    (sq: Square) => {
      if (selected && selected !== sq && targets.has(sq)) {
        attemptMove(selected, sq);
        return;
      }
      if (isOwn(sq)) {
        if (!interactive) {
          if (blockedHint !== null) {
            shake(sq, sq);
            onBlocked?.(blockedHint);
          }
          return;
        }
        setSel(selected === sq ? null : { fen, square: sq });
        return;
      }
      if (selected) {
        // A selection can outlive the connection it was made on; that is not an illegal move.
        if (interactive) signalIllegal(selected, sq);
        setSel(null);
      }
    },
    [attemptMove, blockedHint, fen, interactive, isOwn, onBlocked, selected, shake, signalIllegal, targets],
  );

  const squareFromPoint = useCallback(
    (clientX: number, clientY: number): Square | null => {
      const el = boardRef.current;
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const col = Math.floor(((clientX - r.left) / r.width) * 8);
      const row = Math.floor(((clientY - r.top) / r.height) * 8);
      if (col < 0 || col > 7 || row < 0 || row > 7) return null;
      return displayToSquare(col, row, orientation);
    },
    [orientation],
  );

  /* ---- pointer (mouse, touch, pen) ---- */

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (readOnly || activePromo) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const sq = squareFromPoint(e.clientX, e.clientY);
    if (!sq) return;
    setFocusSq(sq);

    if (interactive && isOwn(sq) && !(selected && targets.has(sq))) {
      pressRef.current = {
        from: sq,
        x0: e.clientX,
        y0: e.clientY,
        pointerId: e.pointerId,
        wasSelected: selected === sq,
        dragging: false,
      };
      setSel({ fen, square: sq });
      boardRef.current?.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }
    pressRef.current = null;
    activate(sq);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const press = pressRef.current;
    if (!press || press.pointerId !== e.pointerId) return;
    if (!press.dragging) {
      if (Math.hypot(e.clientX - press.x0, e.clientY - press.y0) < 4) return;
      press.dragging = true;
    }
    const r = boardRef.current!.getBoundingClientRect();
    setDrag({ from: press.from, x: e.clientX - r.left, y: e.clientY - r.top, size: r.width / 8 });
    setHover(squareFromPoint(e.clientX, e.clientY));
  };

  const endPress = (e: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const press = pressRef.current;
    if (!press || press.pointerId !== e.pointerId) return;
    pressRef.current = null;
    if (boardRef.current?.hasPointerCapture(e.pointerId)) boardRef.current.releasePointerCapture(e.pointerId);
    setDrag(null);
    setHover(null);
    if (cancelled) return;
    if (press.dragging) {
      const to = squareFromPoint(e.clientX, e.clientY);
      if (!to || to === press.from) return; // dropped back / off board: piece returns, stays selected
      attemptMove(press.from, to);
    } else if (press.wasSelected) {
      setSel(null); // second click on the selected piece deselects
    }
  };

  /* ---- keyboard ---- */

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (readOnly || activePromo) return;
    const { col, row } = squareToDisplay(focusSq, orientation);
    const delta: Record<string, [number, number]> = {
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
    };
    if (delta[e.key]) {
      e.preventDefault();
      const [dc, dr] = delta[e.key];
      const nc = Math.min(7, Math.max(0, col + dc));
      const nr = Math.min(7, Math.max(0, row + dr));
      const next = displayToSquare(nc, nr, orientation);
      setFocusSq(next);
      boardRef.current?.querySelector<HTMLElement>(`[data-square="${next}"]`)?.focus();
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      activate(focusSq);
    } else if (e.key === "Escape") {
      setSel(null);
    }
  };

  /* ---- render ---- */

  const dragging = drag?.from ?? null;
  const rows = useMemo(() => [0, 1, 2, 3, 4, 5, 6, 7], []);

  return (
    <div
      ref={boardRef}
      role={readOnly ? "img" : "grid"}
      aria-label={label}
      className="relative aspect-square w-full touch-none select-none rounded-board shadow-board"
      style={{ containerType: "inline-size" }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => endPress(e, false)}
      onPointerCancel={(e) => endPress(e, true)}
      onKeyDown={onKeyDown}
      onFocus={(e) => {
        // Keep the roving-focus square in sync with whatever cell actually has focus.
        const square = (e.target as HTMLElement).dataset.square as Square | undefined;
        if (square && square !== focusSq) setFocusSq(square);
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Checker pattern painted once — no sub-pixel seams between squares. */}
      <div
        aria-hidden
        className="absolute inset-0 overflow-hidden rounded-board"
        style={{
          background:
            "repeating-conic-gradient(var(--color-sq-dark) 0 25%, var(--color-sq-light) 0 50%) 0 0 / 25% 25%",
        }}
      />

      {/* Squares: highlights, hints, coordinates, a11y grid */}
      <div className="absolute inset-0 grid grid-cols-8 grid-rows-8 overflow-hidden rounded-board">
        {rows.map((row) => (
          <div role={readOnly ? undefined : "row"} key={row} className="contents">
            {rows.map((col) => {
              const sq = displayToSquare(col, row, orientation);
              const piece = pieceAt.get(sq);
              const hint = targets.get(sq) ?? "none";
              const isSel = selected === sq;
              const isCheck = checkSquare === sq;
              const labelParts = [sq, piece ? pieceName(piece.color, piece.type) : "empty"];
              if (isSel) labelParts.push("selected");
              if (hint !== "none") labelParts.push(hint === "capture" ? "capture available" : "legal move");
              if (isCheck) labelParts.push("in check");
              return (
                <SquareCell
                  key={sq}
                  square={sq}
                  col={col}
                  row={row}
                  light={isLightSquare(sq)}
                  label={labelParts.join(", ")}
                  focusable={!readOnly && focusSq === sq}
                  lastMove={!!lastMove && (lastMove.from === sq || lastMove.to === sq)}
                  selected={isSel}
                  check={isCheck}
                  hint={hint}
                  dropTarget={!!dragging && hover === sq && sq !== dragging}
                  flashKey={flash && flash.to === sq && flash.to !== flash.from ? flash.n : null}
                  ghost={dragging === sq && piece ? { color: piece.color, type: piece.type } : null}
                  showRank={showCoordinates && col === 0}
                  showFile={showCoordinates && row === 7}
                />
              );
            })}
          </div>
        ))}
      </div>

      {/* Pieces: absolutely positioned so they can animate between squares */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        {tracked.pieces.map((p) => {
          const isDragged = dragging === p.square && drag !== null;
          const { col, row } = squareToDisplay(p.square, orientation);
          const shaking = flash && flash.from === p.square;
          return (
            <div
              key={p.id}
              className="absolute left-0 top-0 h-[12.5%] w-[12.5%]"
              style={{
                transform: isDragged
                  ? `translate(${drag.x - drag.size / 2}px, ${drag.y - drag.size / 2}px) scale(1.12)`
                  : `translate(${col * 100}%, ${row * 100}%)`,
                transition:
                  isDragged || tracked.instant
                    ? "none"
                    : "transform 170ms var(--ease-out-soft)",
                zIndex: isDragged ? 30 : 10,
              }}
            >
              <div
                key={shaking ? `s${flash.n}` : "still"}
                className={`h-full w-full p-[5%] ${shaking ? "animate-shake" : ""} ${
                  isDragged ? "drop-shadow-[0_10px_14px_rgb(0_0_0/0.45)]" : "drop-shadow-[0_2px_1.5px_rgb(0_0_0/0.35)]"
                }`}
              >
                <ChessPiece color={p.color} type={p.type} className="h-full w-full" />
              </div>
            </div>
          );
        })}
      </div>

      {activePromo && playerColor && (
        <PromotionPicker
          square={activePromo.to}
          color={playerColor}
          orientation={orientation}
          onPick={(piece) => {
            setPromo(null);
            setSel(null);
            onMove?.(activePromo.from, activePromo.to, piece);
          }}
          onCancel={() => {
            setPromo(null);
            setSel(null);
          }}
        />
      )}

      <div className="sr-only" aria-live="assertive">
        {announcement}
      </div>
    </div>
  );
}
