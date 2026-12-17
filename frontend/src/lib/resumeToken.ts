/**
 * The secret that lets this tab return to its game after a reload or a dropped
 * connection. sessionStorage keeps it per tab. Storage can be blocked (private
 * modes, strict settings), so a copy in memory still covers dropped connections.
 */
const KEY = "nocturne.resumeToken";

let memory: string | null = null;

function stored(): string | null {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function load(): string | null {
  return memory ?? stored();
}

export function save(token: string): void {
  memory = token;
  try {
    sessionStorage.setItem(KEY, token);
  } catch {
    // The in-memory copy is the fallback.
  }
}

export function clear(): void {
  memory = null;
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing was stored.
  }
}

/** Whether reloading the page would still find the token. */
export function survivesReload(): boolean {
  return stored() !== null;
}
