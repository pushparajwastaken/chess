"use client";
import { MOVE } from "@/app/Game/page";
import { Chess, Color, PieceSymbol, Square } from "chess.js";
import { useState } from "react";

export const ChessBoard = ({
  board,
  chess,
  socket,
  setBoard,
}: {
  chess: any;
  board: ({
    square: Square;
    type: PieceSymbol;
    color: Color;
  } | null)[][];
  socket: WebSocket;
  setBoard: any;
}) => {
  const [from, setFrom] = useState<Square | null>(null);
  const [to, setTo] = useState<Square | null>(null);

  return (
    <div className="text-mono text-white">
      {board.map((row, i) => {
        return (
          <div key={i} className="flex">
            {row.map((square, j) => {
              const squareRepresentation = (String.fromCharCode(97 + (j % 8)) +
                "" +
                (8 - i)) as Square;
              return (
                <div
                  onClick={() => {
                    console.log("Clicked:", squareRepresentation);
                    if (!from) {
                      setFrom(squareRepresentation);
                    } else {
                      console.log("Moving", from, "->", squareRepresentation);
                      socket.send(
                        JSON.stringify({
                          type: MOVE,
                          payload: {
                            move: {
                              from,
                              to: squareRepresentation,
                            },
                          },
                        }),
                      );

                      setFrom(null);
                    }
                  }}
                  key={j}
                  className={`w-8 h-8 ${(i + j) % 2 === 0 ? "bg-green-500" : "bg-green-300"}`}
                >
                  <div className="flex justify-center h-full w-full">
                    <div className="h-full justify-center flex flex-col">
                      {square && (
                        <img
                          src={`/${square.color}${square.type}.png`}
                          alt={`${square.color}${square.type}`}
                          className="w-full h-full object-contain p-1"
                          draggable={false}
                        />
                      )}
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
