import type { Clock, Socket } from "./gameConnection";
import type { ClientMessage } from "./protocol";

/** Test doubles for the connection and session tests. */

export class FakeClock implements Clock {
  private time = 1_000_000;
  private timers = new Set<{ at: number; fn: () => void }>();

  now = () => this.time;

  after = (ms: number, fn: () => void) => {
    const timer = { at: this.time + ms, fn };
    this.timers.add(timer);
    return () => void this.timers.delete(timer);
  };

  get pending() {
    return this.timers.size;
  }

  /** Let time pass, running each timer when it is due. */
  advance(ms: number) {
    const end = this.time + ms;
    for (;;) {
      const next = [...this.timers].filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      this.timers.delete(next);
      this.time = Math.max(this.time, next.at);
      next.fn();
    }
    this.time = end;
  }

  /** Let time pass with nothing running, as in a frozen tab or a sleeping laptop. Overdue timers run on the next advance. */
  freeze(ms: number) {
    this.time += ms;
  }
}

export class FakeSocket {
  readyState = 0;
  sent: ClientMessage[] = [];
  closeCalls = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;

  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  /** Like a dead link: asking to close does not produce a close event. */
  close() {
    this.closeCalls += 1;
    this.readyState = 2;
  }

  serverOpens() {
    this.readyState = 1;
    this.onopen?.();
  }
  serverSends(message: unknown) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  serverCloses(code = 1006) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
  sentTypes() {
    return this.sent.map((m) => m.type);
  }
}

export function fakeNetwork() {
  const sockets: FakeSocket[] = [];
  return {
    sockets,
    createSocket: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket as unknown as Socket;
    },
    get latest() {
      return sockets[sockets.length - 1];
    },
  };
}
