import { close, send, sendError, type Conn } from "./conn.ts";
import { CLOSE_REPLACED, INVITE_IDLE_MS } from "./protocol.ts";

export interface InvitedPlayer {
  conn: Conn;
  token: string;
}

interface Waiting {
  token: string;
  /** null while the player is disconnected. Their token brings them back. */
  conn: Conn | null;
}

interface Invite {
  code: string;
  host: Waiting;
  /** Only while waiting for an absent host: with both connected, the game starts. */
  guest: Waiting | null;
  expiry?: ReturnType<typeof setTimeout>;
}

/** No 0/o or 1/l/i, so that a code can be read out. */
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const CODE_LENGTH = 8;
/** Abandoned invites beyond this are dropped, oldest first, so they cannot fill the memory. */
export const MAX_IDLE_INVITES = 10_000;

function randomCode(): string {
  let code = "";
  while (code.length < CODE_LENGTH) {
    const [byte] = crypto.getRandomValues(new Uint8Array(1));
    // Values past the last full round would make some letters likelier than others.
    if (byte! < 256 - (256 % ALPHABET.length)) code += ALPHABET[byte! % ALPHABET.length];
  }
  return code;
}

/**
 * Private games that have not started. An invite becomes a game as soon as its
 * host and a guest are both connected. It outlives its host's connection,
 * because leaving the page to send the link often drops it on a phone.
 */
export class Invites {
  private readonly byCode = new Map<string, Invite>();
  private readonly byToken = new Map<string, Invite>();
  private readonly byConn = new Map<Conn, Invite>();
  /** Invites with nobody connected, the longest abandoned first. */
  private readonly idle = new Set<Invite>();

  /** `onReady` gets the player who completed the pair first: they are certain to be looking. */
  constructor(private readonly onReady: (arrived: InvitedPlayer, waited: InvitedPlayer) => void) {}

  has(conn: Conn): boolean {
    return this.byConn.has(conn);
  }

  create(conn: Conn): void {
    let code = randomCode();
    while (this.byCode.has(code)) code = randomCode();
    const invite: Invite = { code, host: { token: crypto.randomUUID(), conn: null }, guest: null };
    this.byCode.set(code, invite);
    this.byToken.set(invite.host.token, invite);
    this.arrive(invite, invite.host, conn);
  }

  join(conn: Conn, code: string): void {
    const invite = this.byCode.get(code);
    if (!invite) {
      sendError(conn, "invite_not_found");
      return;
    }
    // Most likely the same friend opening the link again.
    if (invite.guest) {
      const first = invite.guest.conn;
      this.removeGuest(invite, invite.guest);
      if (first) sendError(first, "invite_not_found");
    }
    invite.guest = { token: crypto.randomUUID(), conn: null };
    this.byToken.set(invite.guest.token, invite);
    this.arrive(invite, invite.guest, conn);
  }

  /** False if the token does not belong to an open invite. */
  resume(conn: Conn, token: string): boolean {
    const invite = this.byToken.get(token);
    const seat = invite?.host.token === token ? invite.host : invite?.guest;
    // Whatever else the token opens, the connection can only wait in one place.
    if (seat?.conn !== conn) this.disconnect(conn);
    if (!invite || !seat) return false;
    this.arrive(invite, seat, conn);
    return true;
  }

  /** The player gives up. Without a host there is no invite. */
  leave(conn: Conn): void {
    const invite = this.byConn.get(conn);
    if (!invite) return;
    if (invite.guest?.conn === conn) {
      this.removeGuest(invite, invite.guest);
      this.expireWhenIdle(invite);
    } else {
      this.remove(invite);
    }
  }

  /** The player may come back with their token. */
  disconnect(conn: Conn): void {
    const invite = this.byConn.get(conn);
    if (!invite) return;
    this.byConn.delete(conn);
    if (invite.host.conn === conn) invite.host.conn = null;
    else if (invite.guest) invite.guest.conn = null;
    this.expireWhenIdle(invite);
  }

  private arrive(invite: Invite, seat: Waiting, conn: Conn): void {
    const replaced = seat.conn;
    if (replaced) this.byConn.delete(replaced);
    seat.conn = conn;
    this.byConn.set(conn, invite);
    clearTimeout(invite.expiry);
    this.idle.delete(invite);
    // Only after the seat has changed hands, so the old connection's close is not taken for the player leaving.
    if (replaced && replaced !== conn) {
      close(replaced, CLOSE_REPLACED, "This invite was opened on another connection");
    }

    const { host, guest } = invite;
    send(conn, { type: "invite", payload: { code: invite.code, token: seat.token, host: seat === host } });
    const other = seat === host ? guest : host;
    if (!other?.conn) return;
    const waited = { conn: other.conn, token: other.token };
    this.remove(invite);
    this.onReady({ conn, token: seat.token }, waited);
  }

  private expireWhenIdle(invite: Invite): void {
    if (invite.host.conn || invite.guest?.conn) return;
    invite.expiry = setTimeout(() => this.remove(invite), INVITE_IDLE_MS);
    // Nobody is connected, so a waiting invite must not keep the process alive.
    invite.expiry.unref();
    this.idle.add(invite);
    if (this.idle.size > MAX_IDLE_INVITES) {
      const [oldest] = this.idle;
      if (oldest) this.remove(oldest);
    }
  }

  private removeGuest(invite: Invite, guest: Waiting): void {
    this.byToken.delete(guest.token);
    if (guest.conn) this.byConn.delete(guest.conn);
    invite.guest = null;
  }

  private remove(invite: Invite): void {
    clearTimeout(invite.expiry);
    this.idle.delete(invite);
    this.byCode.delete(invite.code);
    for (const seat of [invite.host, invite.guest]) {
      if (!seat) continue;
      this.byToken.delete(seat.token);
      if (seat.conn) this.byConn.delete(seat.conn);
    }
  }
}
