const PARAM = "invite";
const CODE = /^[a-z0-9]{8}$/;

export const isInviteCode = (code: string) => CODE.test(code);

export const inviteUrl = (origin: string, code: string) => `${origin}/play?${PARAM}=${code}`;

/**
 * The code in a page address, or null if it is not an invite link. The code may
 * still be malformed, e.g. when part of the link was lost in copying.
 */
export function inviteFrom(search: string): string | null {
  const code = new URLSearchParams(search).get(PARAM);
  return code === null ? null : code.trim().toLowerCase();
}
