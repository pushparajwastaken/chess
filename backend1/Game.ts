import { Chess } from "chess.js";
import type WebSocket from "ws";
import { GAME_OVER, INIT_GAME, MOVE } from "./messages.ts";

export class Game {
  public player1: WebSocket;
  public player2: WebSocket;
  public board: Chess;
  private startTime: Date;
  private moveCount = 0;

  constructor(player1: WebSocket, player2: WebSocket) {
    this.player1 = player1;
    this.player2 = player2;
    this.board = new Chess();
    this.startTime = new Date();

    this.player1.send(
      JSON.stringify({
        type: INIT_GAME,
        payload: {
          color: "white",
        },
      }),
    );

    this.player2.send(
      JSON.stringify({
        type: INIT_GAME,
        payload: {
          color: "black",
        },
      }),
    );
  }

  makeMove(
    socket: WebSocket,
    move: {
      from: string;
      to: string;
      promotion?: string;
    },
  ) {
    // Ensure it's the correct player's turn
    if (this.moveCount % 2 === 0 && socket !== this.player1) {
      return;
    }

    if (this.moveCount % 2 === 1 && socket !== this.player2) {
      return;
    }

    try {
      this.board.move(move);
    } catch (err) {
      console.error("Invalid move:", err);
      return;
    }

    this.moveCount++;

    // Send the move to both players
    const moveMessage = JSON.stringify({
      type: MOVE,
      payload: move,
    });

    this.player1.send(moveMessage);
    this.player2.send(moveMessage);

    // Check for game over
    if (this.board.isGameOver()) {
      const winner = this.board.turn() === "w" ? "black" : "white";

      const gameOverMessage = JSON.stringify({
        type: GAME_OVER,
        payload: {
          winner,
        },
      });

      this.player1.send(gameOverMessage);
      this.player2.send(gameOverMessage);
    }
  }
}
