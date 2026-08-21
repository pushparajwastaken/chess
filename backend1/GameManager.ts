import type WebSocket from "ws";
import { INIT_GAME, MOVE } from "./messages.ts";
import { Game } from "./Game.ts";

export class GameManager {
  private games: Game[];
  private pendingUser: WebSocket | null;
  private users: WebSocket[];
  constructor() {
    this.games = [];
    this.pendingUser = null;
    this.users = [];
  }
  addUser(socket: WebSocket) {
    this.users.push(socket);
    this.addHandler(socket);
  }
  removeUser(socket: WebSocket) {
    this.users = this.users.filter((user) => user != socket);
    this.games = this.games.filter(
      (game) => game.player1 !== socket && game.player2 !== socket,
    );

    if (this.pendingUser === socket) {
      this.pendingUser = null;
    }
  }
  private addHandler(socket: WebSocket) {
    socket.on("message", (data) => {
      let message;

      try {
        message = JSON.parse(data.toString());
      } catch {
        socket.send(
          JSON.stringify({
            type: "error",
            payload: { message: "Invalid JSON" },
          }),
        );
        return;
      }

      if (message.type == INIT_GAME) {
        //we check if the pending user exists or not
        //if he exists we start the game and if he doesn't we make the current user
        //the pending user
        if (this.pendingUser) {
          const game = new Game(this.pendingUser, socket);
          this.games.push(game);
          this.pendingUser = null;
        } else {
          this.pendingUser = socket;
        }
      }
      if (message.type === MOVE) {
        console.log("Inside move");

        const game = this.games.find(
          (game) => game.player1 === socket || game.player2 === socket,
        );
        if (game) {
          console.log("Inside make move");
          game.makeMove(socket, message.payload.move);
        }
      }
    });
  }
}
