import type { Color, PieceSymbol } from "chess.js";
import { memo, type ReactNode } from "react";

/**
 * "Nocturne" piece set — original vector pieces drawn for this project.
 * Shared 100×100 grid: plinth at the bottom, silhouettes built from simple
 * forms so they stay crisp from 16px (captured-piece rows) to 120px squares.
 */

interface Paint {
  fill: string;
  stroke: string;
  detail: string;
}

const PALETTE: Record<Color, Paint> = {
  w: { fill: "#f3efe6", stroke: "#23262b", detail: "#23262b" },
  b: { fill: "#25282d", stroke: "#0b0c0e", detail: "#c7c1b2" },
};

/** Black pieces shown on the dark UI (captured rows) need a light outline to stay visible. */
const ON_DARK_BLACK: Paint = { fill: "#2c3036", stroke: "#9da2aa", detail: "#c7c1b2" };

const Plinth = ({ y = 80, w = 56 }: { y?: number; w?: number }) => (
  <rect x={50 - w / 2} y={y} width={w} height={10} rx={3} />
);

const SHAPES: Record<PieceSymbol, (p: Paint) => ReactNode> = {
  p: () => (
    <>
      <path d="M33 81 C33 71 40 65 44 58 L56 58 C60 65 67 71 67 81 Z" />
      <rect x={37} y={53} width={26} height={7} rx={3.5} />
      <circle cx={50} cy={39} r={13.5} />
      <Plinth y={80} w={54} />
    </>
  ),
  r: (p) => (
    <>
      <path d="M33 74 L36 40 L64 40 L67 74 Z" />
      <rect x={28} y={72} width={44} height={9} rx={2.5} />
      <rect x={30} y={34} width={40} height={8} rx={2.5} />
      <path d="M30 35 L30 15 L39 15 L39 22 L45.5 22 L45.5 15 L54.5 15 L54.5 22 L61 22 L61 15 L70 15 L70 35 Z" />
      <path d="M38 50 H62" fill="none" stroke={p.detail} strokeOpacity={0.45} strokeWidth={2} />
      <Plinth y={80} w={58} />
    </>
  ),
  n: (p) => (
    <>
      <rect x={28} y={73} width={44} height={9} rx={2.5} />
      <path d="M35 74 C36 64 43 58 47 53 C41 56 33 58 27 56 C22.5 54.5 20.5 49 23.5 44.5 L39 25 C43 19 48.5 15 53 10 L57.5 18.5 C68.5 23 75.5 35.5 75 50 C74.7 60 71 68 69 74 Z" />
      <path d="M59 21 C67 29 71 41 70.5 56" fill="none" stroke={p.detail} strokeOpacity={0.5} strokeWidth={2.2} strokeLinecap="round" />
      <circle cx={45.5} cy={32} r={2.8} fill={p.detail} stroke="none" />
      <circle cx={28.5} cy={49.5} r={1.6} fill={p.detail} stroke="none" />
      <Plinth y={80} w={58} />
    </>
  ),
  b: (p) => (
    <>
      <path d="M31 82 C31 76 38 73 50 73 C62 73 69 76 69 82 Z" />
      <path d="M40 74 L42.5 62 L57.5 62 L60 74 Z" />
      <path d="M50 17 C36 29 33.5 43 37.5 52.5 C40 58.5 44.5 62 50 62 C55.5 62 60 58.5 62.5 52.5 C66.5 43 64 29 50 17 Z" />
      <rect x={37} y={57} width={26} height={7} rx={3.5} />
      <path d="M56.5 31 L46.5 45" fill="none" stroke={p.detail} strokeWidth={2.6} strokeLinecap="round" />
      <circle cx={50} cy={13} r={4.5} />
      <Plinth y={81} w={52} />
    </>
  ),
  q: () => (
    <>
      <rect x={26} y={73} width={48} height={9} rx={3} />
      <path d="M30 47 C38 57 38.5 65 34 74 L66 74 C61.5 65 62 57 70 47 Z" />
      <path d="M28 48 L23.5 22.5 L33.5 36.5 L37 16.5 L44.5 34 L50 12.5 L55.5 34 L63 16.5 L66.5 36.5 L76.5 22.5 L72 48 Z" />
      <rect x={27} y={44} width={46} height={7} rx={3} />
      <circle cx={23.5} cy={20.5} r={3.8} />
      <circle cx={37} cy={14.5} r={3.8} />
      <circle cx={50} cy={10.5} r={3.8} />
      <circle cx={63} cy={14.5} r={3.8} />
      <circle cx={76.5} cy={20.5} r={3.8} />
      <Plinth y={81} w={60} />
    </>
  ),
  k: () => (
    <>
      <rect x={26} y={73} width={48} height={9} rx={3} />
      <path d="M32 49 C38 58 38.5 66 34 74 L66 74 C61.5 66 62 58 68 49 Z" />
      <path d="M46.8 8 H53.2 V15.5 H60.5 V21.5 H53.2 V38 H46.8 V21.5 H39.5 V15.5 H46.8 Z" />
      <path d="M30.5 51 C23.5 41 29 29.5 40 31.5 C44.5 32.3 47.6 35.6 50 39.5 C52.4 35.6 55.5 32.3 60 31.5 C71 29.5 76.5 41 69.5 51 Z" />
      <rect x={29} y={47} width={42} height={7} rx={3} />
      <Plinth y={81} w={60} />
    </>
  ),
};

const NAMES: Record<PieceSymbol, string> = {
  p: "pawn",
  n: "knight",
  b: "bishop",
  r: "rook",
  q: "queen",
  k: "king",
};

export const pieceName = (color: Color, type: PieceSymbol) =>
  `${color === "w" ? "white" : "black"} ${NAMES[type]}`;

interface ChessPieceProps {
  color: Color;
  type: PieceSymbol;
  className?: string;
  /** Decorative by default (squares carry the accessible label). */
  title?: string;
  /** "board" (default) or "ui" for pieces drawn on the dark interface. */
  surface?: "board" | "ui";
}

export const ChessPiece = memo(function ChessPiece({ color, type, className, title, surface = "board" }: ChessPieceProps) {
  const paint = surface === "ui" && color === "b" ? ON_DARK_BLACK : PALETTE[color];
  return (
    <svg
      viewBox="0 0 100 100"
      className={className}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      focusable="false"
    >
      <g
        fill={paint.fill}
        stroke={paint.stroke}
        strokeWidth={2.6}
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        {SHAPES[type](paint)}
      </g>
    </svg>
  );
});
