import type WebSocket from "ws";
import { INIT_GAME } from "./messages";

export class GameManager {
  private games: Game[];
  private pendingUser: WebSocket;
  private users: WebSocket[];
  constructor() {
    this.games = [];
  }
  addUser(socket: WebSocket) {
    this.users.push(socket);
    this.addHandler(socket);
  }
  removeUser(socket: WebSocket) {
    this.users = this.users.filter((user) => user != socket);
  }
  private addHandler(socket: WebSocket) {
    socket.on("message", (data) => {
      const message = JSON.parse(data.toString());
      if (message.type == INIT_GAME) {
        //we check if the pending user exists or not
        //if he exists we start the game and if he doesn't we make the current user
        //the pending user
        if (this.pendingUser) {
          //start the game
        } else {
          this.pendingUser = socket;
        }
      }
    });
  }
}
