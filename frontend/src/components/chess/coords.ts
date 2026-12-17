import type { Color, Square } from "chess.js";

export const FILES = "abcdefgh";

/** Board square → display column/row (row 0 = top edge as the player sees it). */
export function squareToDisplay(square: Square, orientation: Color) {
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]);
  return orientation === "w"
    ? { col: file, row: 8 - rank }
    : { col: 7 - file, row: rank - 1 };
}

/** Display column/row → board square. */
export function displayToSquare(col: number, row: number, orientation: Color): Square {
  return (orientation === "w"
    ? `${FILES[col]}${8 - row}`
    : `${FILES[7 - col]}${row + 1}`) as Square;
}

export const isLightSquare = (square: Square) =>
  (square.charCodeAt(0) - 97 + Number(square[1])) % 2 === 0; // a8, h1 light; a1 dark
