"use client";
import { Color, PieceSymbol, Square } from "chess.js";
import { useState } from "react";

export const ChessBoard = ({
  board,
  socket,
}: {
  board: ({
    square: Square;
    type: PieceSymbol;
    color: Color;
  } | null)[][];
  socket: WebSocket;
}) => {
  const [from, setFrom] = useState<Square | null>(null);
  const [to, setTo] = useState<Square | null>(null);

  return (
    <div className="text-mono text-white">
      {board.map((row, i) => {
        return (
          <div key={i} className="flex">
            {row.map((square, j) => {
              return (
                <div
                  onClick={() => {
                    if (!from) {
                      setFrom(square?.square ?? null);
                    } else {
                      setTo(square?.square ?? null);
                      socket.send(
                        JSON.stringify({
                          type: "move",
                          payload: {
                            from,
                            to,
                          },
                        }),
                      );
                    }
                  }}
                  key={j}
                  className={`w-8 h-8 ${(i + j) % 2 === 0 ? "bg-green-500" : "bg-green-300"}`}
                >
                  <div className="flex justify-center h-full w-full">
                    <div className="h-full justify-center flex flex-col">
                      {square ? square.type : ""}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
};
