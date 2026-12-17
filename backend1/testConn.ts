import type { Conn } from "./conn.ts";
import type { ServerMessage } from "./protocol.ts";

type Payload<T extends ServerMessage["type"]> =
  Extract<ServerMessage, { type: T }> extends { payload: infer P } ? P : undefined;

/** A connection for tests that records everything the server does to it. */
export class FakeConn implements Conn {
  /** Everything but clock messages, which accompany most others and have their own tests. */
  messages: ServerMessage[] = [];
  clocks: Payload<"clock">[] = [];
  /** The types of all messages in the order they arrived, clocks included. */
  order: ServerMessage["type"][] = [];
  closeCode: number | undefined;

  send(data: string) {
    const message: ServerMessage = JSON.parse(data);
    this.order.push(message.type);
    if (message.type === "clock") this.clocks.push(message.payload);
    else this.messages.push(message);
  }

  close(code?: number) {
    this.closeCode = code;
  }

  payloads<T extends ServerMessage["type"]>(type: T): Payload<T>[] {
    return this.messages
      .filter((message) => message.type === type)
      .map((message) => ("payload" in message ? message.payload : undefined) as Payload<T>);
  }

  errors() {
    return this.payloads("error").map((error) => error.code);
  }

  /** Forget earlier messages, so a test can assert on exactly what follows. */
  clear() {
    this.messages = [];
    this.clocks = [];
    this.order = [];
  }
}
