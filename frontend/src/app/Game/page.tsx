"use client";
import { ChessBoard } from "@/Components/ChessBoard";
import { useSocket } from "@/Hooks/useSocket";
import { useEffect, useRef, useState } from "react";
import { Chess } from "chess.js";
export const INIT_GAME = "init_game";
export const MOVE = "move";
export const GAME_OVER = "game_over";
export default function Game() {
  const socket = useSocket();
  const chessRef = useRef(new Chess());

  const [board, setBoard] = useState(chessRef.current.board());
  useEffect(() => {
    if (!socket) {
      return;
    }
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data);
      console.log(message);
      switch (message.type) {
        case INIT_GAME:
          chessRef.current = new Chess();
          setBoard(chessRef.current.board());
          break;

        case MOVE:
          chessRef.current.move(message.payload);
          setBoard(chessRef.current.board());
          break;
        case GAME_OVER:
          console.log("Game over");
          break;
      }
    };
  }, [socket]);
  if (!socket) return <div>Connecting....</div>;
  return (
    <div className="justify-center flex">
      <div className="pt-8 max-w-5xl w-full">
        <div className=" grid grid-cols-6  gap-4">
          <div className="col-span-4  w-full flex justify-center">
            <ChessBoard board={board} socket={socket} />
          </div>
          <div className="col-span-2  w-full flex justify-center items-center">
            <button
              className="bg-blue-500 hover:bg-blue-800 text-white font-bold py-2
            px-4 rounded"
              onClick={() => {
                socket.send(
                  JSON.stringify({
                    type: INIT_GAME,
                  }),
                );
              }}
            >
              Play
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
