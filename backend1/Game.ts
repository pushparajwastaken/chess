import { Chess } from "chess.js";
import type WebSocket from "ws";
import { GAME_OVER, INIT_GAME, MOVE } from "./messages.ts";

export class Game {
  public player1: WebSocket;
  public player2: WebSocket;
  public board: Chess;
  private StartTime: Date;
  private moveCount = 0;
  constructor(player1: WebSocket, player2: WebSocket) {
    this.player1 = player1;
    this.player2 = player2;
    this.board = new Chess();
    this.StartTime = new Date();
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
      promotion?: string | undefined;
    },
  ) {
    //validatev the type of move using zod
    if (this.moveCount % 2 === 0 && socket !== this.player1) {
      return;
    }
    if (this.moveCount % 2 === 1 && socket !== this.player2) {
      return;
    }
    console.log("did not early return");

    try {
      this.board.move(move);
    } catch (e) {
      console.log(e);

      return;
    }
    //is this the users move
    //is it a vaild move
    //update the board
    // push the move
    //check if the game is over
    console.log("move success");
    if (this.board.isGameOver()) {
      //send the messaage to both the players
      this.player1.emit(
        JSON.stringify({
          type: GAME_OVER,
          payload: {
            winner: this.board.turn() === "w" ? "black" : "white",
          },
        }),
      );
      return;
    }
    if (this.board.moves.length % 2 == 1) {
      this.player1.send(
        JSON.stringify({
          type: MOVE,
          player2: move,
        }),
      );
    } else {
      this.player2.send(
        JSON.stringify({
          type: MOVE,
          player1: move,
        }),
      );
    }
    this.moveCount++;
    //send the updated board to both players
  }
}
