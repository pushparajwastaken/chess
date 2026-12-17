# Stability and Core Game Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make one online chess game reliable from start to finish: no remote crashes, correct results, no stranded players, resumable after a reload, and protected by tests and CI.

**Architecture:** Keep the server-authoritative chess.js design. Put a validating parser in front of `GameManager`, give `Game` a lifecycle and per-player tokens, then teach the existing Nocturne frontend the richer messages. Both packages stay separate; there is no workspace restructure.

**Tech Stack:** Bun 1.4, `ws` API (Bun's built-in implementation), chess.js 1.4, Next.js 16, React 19, TypeScript 5, `bun test`.

**Spec:** The audit below, plus `docs/frontend-backend-requirements.md` (R1–R7). This plan replaces the Phase 0 and Phase 2 ordering in `docs/product-audit/05-implementation-roadmap.md`; most of that roadmap's Phase 1 (design and board) is already built in the working tree.

---

## Audit, 2026-12-16

### Check results

| Check | Frontend | Backend |
|---|---|---|
| Type check | Pass | Pass (scratch copy; the repo has no backend `node_modules` or `typecheck` script) |
| Lint | Pass, 0 problems | Not configured |
| Tests | **None exist** | **None exist** |
| Build | Pass, 5 routes | Not applicable |
| Browser check | Not run in this audit | Not applicable |
| Dependency audit | 17 advisories: 2 critical, 7 high, 8 moderate | 1 high |

### Findings

"Reproduced" means it was triggered against a scratch copy of the backend today. "Read" means it was found by reading the code and not run.

| # | Severity | Finding | Where | Evidence | Task |
|---|---|---|---|---|---|
| 1 | Critical | Any client can kill the server, and every game on it, by sending `null` or a `move` with no payload | `backend1/GameManager.ts:44,64` | Reproduced: exit code 1 | 2 |
| 2 | Critical | `next@16.2.12` is in the range of published remote-code-execution advisories (Windows-hosted servers, AVIF image optimisation). Real exposure depends on hosting | `frontend/package.json` | `npm audit` | 1 |
| 3 | High | **New.** A player can pass their turn: `move: null` or `"--"` is accepted as a chess.js null move | `backend1/Game.ts:55` | Reproduced | 2 |
| 4 | High | **New.** A text move such as `"e4"` is accepted and relayed, but the opponent's client discards it, so their board is permanently out of step | `backend1/Game.ts:55,66` | Reproduced (server side) | 2 |
| 5 | High | Draws are reported as a win | `backend1/Game.ts:73-74` | Reproduced (threefold: "winner: black") | 3 |
| 6 | High | **New.** Play continues after a drawn game has ended | `backend1/Game.ts:37-86` | Reproduced | 3 |
| 7 | High | When a player disconnects, the opponent is told nothing and waits forever | `backend1/GameManager.ts:18-27` | Reproduced | 4 |
| 8 | High | A reload or network blip loses the game | `frontend/src/lib/useGameSession.ts`, whole backend | Read | 4, 6 |
| 9 | Medium | Two `init_game` messages match a player with themselves | `backend1/GameManager.ts:48-54` | Reproduced | 4 |
| 10 | Medium | An unresponsive queued player is still matched, so the next person gets a ghost | `backend1/GameManager.ts:48` | Reproduced | 4 |
| 11 | Medium | **New.** Client fields are relayed unfiltered: a 2 MB move reached the opponent as 2 MB | `backend1/Game.ts:66` | Reproduced | 2 |
| 12 | Medium | No message size or rate limits. **The earlier roadmap's `maxPayload` fix does not work: Bun's `ws` ignores it** (10 kB passed a 4 kB limit) | `backend1/index.ts:51` | Reproduced | 2 |
| 13 | Medium | **New.** Clicking your own piece while browsing earlier moves says "It's your opponent's move", even on your turn | `frontend/src/components/game/PlayScreen.tsx:89` | Read | 7 |
| 14 | Medium | **New.** With the mobile Moves dialog open, widening past the `lg` breakpoint (rotating a tablet) hides the dialog but leaves the page blocked | `frontend/src/components/game/PlayScreen.tsx:332` | Read | 7 |
| 15 | Medium | **New.** The search timer sits inside an `aria-live` region, so screen readers may announce it every second | `frontend/src/components/game/MatchmakingPanel.tsx:59` | Read | 7 |
| 16 | Medium | No tests and no CI | repo | — | 1–7 |
| 17 | Low | No resign or draw offer | both apps | Read | 3, 6 |
| 18 | Low | Two lockfiles; `@types/bun` is `latest`; no error page or security headers; no root README; unused `compact` prop | repo | Read | 1, 7 |

Also at risk: **the whole Nocturne redesign is uncommitted.** Commit it before Task 1 so later work can be reviewed separately.

Checked and fine: renaming `Components/` to `components/` is recorded correctly by git even on Windows, so it will not break Linux builds. No `.env` file was found in git history.

---

## Decisions for you

**Proposed deferrals.** Each stays out only if you agree:

| Deferred | Why | Cost of adding it now |
|---|---|---|
| Clocks | Needs the lifecycle from Tasks 3–4 first; the UI honestly says "Untimed" | One more task in each app |
| Rematch | "New game" covers the basic need | Small addition to Tasks 3 and 6 |
| Private game links | Needs `/game/[id]` routes | One more task in each app |
| Accounts, ratings, saved games | Needs a database | A separate plan |
| Engine analysis, play vs computer, spectating, puzzles | Not needed for a reliable game | Separate plans |
| Shared protocol package | Restructures both installs; a contract test (Task 5) covers drift | Workspace migration |

**Lockfile.** Task 1 keeps `bun.lock` and deletes `package-lock.json`. If your frontend host installs with npm, change its install command to `bun install` first.

---

## Global Constraints

- No `git commit`, `merge`, `rebase` or `push` without an explicit request. Each task ends with a checkpoint: report results, then stop.
- Use Edit/Write for source changes. Keep `PROGRESS.md` current and out of git.
- Verification order: type check → lint → tests → build → browser check. Never report a check that did not run as passed.
- The server stays the only authority on legality and results.
- The server never throws on client input.
- Deploy the backend before the frontend. Decisive `game_over` messages keep the old `winner` field so the current frontend still works.
- Never log player tokens.

## Review Focus

1. **Duplicated tab.** Browsers copy `sessionStorage`, so two tabs can hold one token. The newest takes over and the old one says so, without the two fighting in a reconnect loop. (Tasks 4, 6)
2. **Both players drop** (for example, a proxy restart). The game survives the grace period for either to return. (Task 4)
3. **Reload after the game ended, or after a server restart.** The player lands in the lobby with a clear message, not an endless spinner. (Task 6)
4. **Connection drops between sending a move and its confirmation.** After resuming, the board shows the server's version, with the move applied once or not at all. (Tasks 5, 6)
5. **Resigning or accepting a draw just as the game ends.** Exactly one result reaches both players. (Task 3)

## Protocol

Client → server:

| type | payload |
|---|---|
| `init_game`, `cancel_seek`, `resign`, `offer_draw`, `accept_draw`, `decline_draw` | none |
| `move` | `{ move: { from, to, promotion? } }` (unchanged) |
| `resume` | `{ token: string }` |

Server → client:

| type | payload |
|---|---|
| `init_game` | `{ color, token }` |
| `move` | `{ from, to, promotion? }`, rebuilt by the server |
| `game_over` | `{ result: "white" \| "black" \| "draw", reason: Reason, winner?: WireColor }` |
| `state` | `{ color, moves: WireMove[], opponentConnected: boolean, drawOfferFrom: WireColor \| null }` |
| `opponent_status` | `{ connected: boolean, graceMs?: number }` |
| `draw_offered`, `draw_declined` | none |
| `error` | `{ code: ErrorCode, message: string }` |

```ts
type Reason = "checkmate" | "stalemate" | "threefold" | "insufficient" | "fifty_move"
            | "resign" | "agreement" | "abandon";
type ErrorCode = "bad_message" | "illegal_move" | "not_your_turn" | "no_game"
               | "already_seeking" | "already_playing" | "resume_failed";
```

Values: grace period 30 000 ms · heartbeat 25 000 ms · largest message 4 096 bytes · rate limit 20-message burst, refilling at 10 per second · close codes 1008 (rate), 1009 (size), 4001 (replaced by another tab).

---

### Task 1: Patched dependencies, one toolchain, CI

Fixes 2 and part of 16 and 18.

**Files:**
- Modify: `frontend/package.json`, `frontend/bun.lock`, `backend1/package.json`, `backend1/bun.lock`
- Delete: `frontend/package-lock.json`
- Create: `.github/workflows/ci.yml`, `backend1/smoke.test.ts`

**Interfaces:**
- Produces: `bun run typecheck` and `bun test` in both packages.

- [ ] **Step 1:** Set `next` and `eslint-config-next` to `16.5.2` (the advisory range ends at 16.4.4). Run `bun audit fix` for transitive packages.
- [ ] **Step 2:** In `backend1`, set `ws` to `^8.23.2`, pin `@types/bun` to `1.3.14`, and move `typescript` `^5` and `@types/ws` to `devDependencies`. Bun uses its own `ws` implementation at runtime, so the npm package's advisory probably does not reach production, but the bump clears the report.
- [ ] **Step 3:** Add `"typecheck": "tsc --noEmit"` and `"test": "bun test"` to both packages, and `@types/bun` `1.3.14` to the frontend's `devDependencies`.
- [ ] **Step 4:** Delete `frontend/package-lock.json` once the lockfile decision above is confirmed.
- [ ] **Step 5:** Write `smoke.test.ts`: start `index.ts` on a spare port and assert `GET /health` returns 200 with `{ ok: true }`.
- [ ] **Step 6:** Write the workflow, on pull requests and pushes to `main`, Ubuntu, Bun 1.4.2. Backend job: `bun install --frozen-lockfile`, typecheck, test. Frontend job: install, typecheck, lint, build. The frontend test step is added in Task 5 with the first frontend tests, because `bun test` fails when it finds none.
- [ ] **Step 7:** Run typecheck, lint, backend tests and build locally. Expected: all pass, and `next` no longer appears in `bun audit`.

> **Known risk:** type check and lint passed on 16.5.2 in a scratch copy, but the build could not run: Windows Application Control blocked the new Next compiler binary there. If it is also blocked in the repo, do not disable the protection. Report it and use the CI build as the evidence.

- [ ] **Checkpoint:** report results and stop.

### Task 2: Validated messages and limits

Fixes 1, 3, 4, 11, 12.

**Files:**
- Create: `backend1/protocol.ts`, `backend1/protocol.test.ts`, `backend1/rateLimit.ts`, `backend1/rateLimit.test.ts`
- Modify: `backend1/GameManager.ts`, `backend1/Game.ts`, `backend1/index.ts`, `backend1/smoke.test.ts`
- Delete: `backend1/messages.ts` (constants move to `protocol.ts`)

**Interfaces:**
- Produces:
  - `parseClientMessage(raw: string): ClientMessage | null`
  - `interface Conn { send(data: string): void; close(code?: number, reason?: string): void }`
  - `GameManager.receive(conn: Conn, raw: string): void`
  - `class TokenBucket { constructor(capacity: number, perSecond: number, now?: () => number); take(): boolean }`
  - Types `ClientMessage`, `ServerMessage`, `WireMove`, `WireColor`, `Reason`, `ErrorCode`, exactly as in Protocol.

- [ ] **Step 1: Write the failing tests**

```ts
test.each(["null", "[]", "42", "{", '{"type":"move"}', '{"type":"move","payload":{}}',
  '{"type":"move","payload":{"move":null}}', '{"type":"move","payload":{"move":"--"}}',
  '{"type":"move","payload":{"move":"e4"}}',
  '{"type":"move","payload":{"move":{"from":"e2","to":"e9"}}}',
  '{"type":"move","payload":{"move":{"from":"e7","to":"e8","promotion":"k"}}}',
])("rejects %s", (raw) => expect(parseClientMessage(raw)).toBeNull());

test("drops unknown fields", () =>
  expect(parseClientMessage('{"type":"move","payload":{"move":{"from":"e2","to":"e4","junk":"x"}}}'))
    .toEqual({ type: "move", payload: { move: { from: "e2", to: "e4" } } }));
```

Also test that `receive` answers each rejected input with `error` code `bad_message` and never throws, including for 10 000 random JSON values, and that `new TokenBucket(20, 10, clock)` allows 20 takes, refuses the 21st, and allows 10 more after one second.

- [ ] **Step 2:** Run `bun test`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement the interfaces. `Game` relays a move rebuilt from the parsed fields, never the client's object.
- [ ] **Step 4:** In `index.ts`, before calling `receive`, close with 1009 when the byte length exceeds 4 096 and with 1008 when the bucket is empty. Do not rely on `maxPayload`. Bun still buffers a message up to its own default limit before this check runs; note that in a comment.
- [ ] **Step 5:** Extend `smoke.test.ts`: send `null`, then a 10 kB message, over real sockets; assert the second closes with 1009 and `/health` still answers.
- [ ] **Step 6:** Remove the per-move `console.log` calls. Run typecheck and tests. Expected: PASS.
- [ ] **Checkpoint:** report results and stop. This is deployable on its own and worth shipping first.

### Task 3: Game lifecycle, results, resign and draw

Fixes 5, 6, and the server half of 17.

**Files:**
- Modify: `backend1/Game.ts`, `backend1/GameManager.ts`
- Create: `backend1/Game.test.ts`

**Interfaces:**
- Consumes: `Conn` and the message types from Task 2.
- Produces:

```ts
type GameCommand = Extract<ClientMessage,
  { type: "move" | "resign" | "offer_draw" | "accept_draw" | "decline_draw" }>;

class Game {
  readonly status: "active" | "finished";
  constructor(white: Conn, black: Conn, opts: {
    onFinish: (game: Game) => void; graceMs?: number; fen?: string });
  colorOf(conn: Conn): WireColor | null;
  handle(color: WireColor, command: GameCommand): void;
}
```

- [ ] **Step 1:** Write failing tests with fake `Conn`s that record messages. Use `fen` to set up positions.

| Test | Expect |
|---|---|
| Fool's mate | `{ result: "black", reason: "checkmate", winner: "black" }` to both |
| Stalemate, threefold, insufficient material, fifty-move | `result: "draw"`, matching reason, no `winner` |
| Wrong turn; illegal move | Only the sender gets `not_your_turn` / `illegal_move`; nothing is relayed |
| Move after a threefold draw | Sender gets `no_game`; opponent gets nothing |
| White resigns | `{ result: "black", reason: "resign", winner: "black" }` |
| Offer then accept | `{ result: "draw", reason: "agreement" }` |
| Offer, then any move | The offer lapses; a later accept does nothing |
| Accepting your own offer, or with no offer | Ignored |
| Both resign back to back | Exactly one `game_over` per player |
| Promotion to each of q, r, b, n | Opponent receives the chosen piece |

- [ ] **Step 2:** Run `bun test Game.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Use `chess.turn()` instead of `moveCount`, and send every ending through one private `finish(result, reason)` that returns early unless `status` is `active`. Check `isCheckmate` before the draw reasons.
- [ ] **Step 4:** On finish, `GameManager` removes the game so the same connection can start another. Add a test that plays two games in a row on the same connections.
- [ ] **Step 5:** Run typecheck and tests. Expected: PASS.
- [ ] **Checkpoint:** report results and stop.

### Task 4: Matchmaking, disconnects and resume

Fixes 7, 9, 10, and the server half of 8.

**Files:**
- Modify: `backend1/GameManager.ts`, `backend1/Game.ts`, `backend1/index.ts`
- Create: `backend1/GameManager.test.ts`

**Interfaces:**
- Consumes: `Game` from Task 3.
- Produces:
  - `GameManager.disconnect(conn: Conn): void`
  - `Game.disconnect(color: WireColor): void`
  - `Game.resume(token: string, conn: Conn): boolean`
  - `Game.tokens: Record<WireColor, string>`, each from `crypto.randomUUID()`

- [ ] **Step 1:** Write failing tests with fake timers.

| Test | Expect |
|---|---|
| Two `init_game` from one connection | One seek, then `already_seeking`; no game |
| `init_game` while playing | `already_playing` |
| `cancel_seek`, then another player seeks | No match; the second player is queued |
| Player drops | Opponent gets `opponent_status { connected: false, graceMs: 30000 }` |
| Grace expires | Opponent gets `{ result: <their color>, reason: "abandon", winner: <their color> }` |
| Resume within grace | Returning player gets `state` with every move in order; opponent gets `connected: true`; no abandonment later |
| Both drop, one returns in time | Game continues; the absent player's own timer still applies |
| Both drop, neither returns | Game is removed; no timers remain |
| Resume while the old connection is open | Old one closes with 4001; its close does not mark the player as gone |
| Unknown or finished token | `resume_failed`; the connection can still seek |

- [ ] **Step 2:** Run `bun test GameManager.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement with `Map<Conn, Game>` and `Map<token, Game>` in place of the array scans. Remove the unused `users` list and `startTime`.
- [ ] **Step 4:** In `index.ts`, ping every 25 s and terminate any socket that has not answered the previous ping. This feeds `disconnect`, so a ghost opponent ends in abandonment instead of an endless wait. Ping/pong was confirmed to work in Bun.
- [ ] **Step 5:** On SIGTERM, stop accepting connections and close the open sockets. Games are in memory, so they end; say so in the README.
- [ ] **Step 6:** Run typecheck and tests. Expected: PASS.
- [ ] **Checkpoint:** report results and stop.

### Task 5: Frontend protocol and state

**Files:**
- Modify: `frontend/src/lib/protocol.ts`, `frontend/src/lib/gameModel.ts`, `.github/workflows/ci.yml`
- Create: `frontend/src/lib/protocol.test.ts`, `frontend/src/lib/gameModel.test.ts`

**Interfaces:**
- Consumes: the Protocol section.
- Produces:
  - `parseServerMessage(raw: unknown): ServerMessage | null`, covering every new type
  - `GameState` gains `outcome: { result: WireColor | "draw"; reason: Reason | null } | null`, `opponentConnected: boolean`, `graceEndsAt: number | null`, `drawOffer: "mine" | "theirs" | null`. `serverWinner` stays until Task 6 removes its last reader.
  - Actions `state_synced`, `move_rejected`, `opponent_status`, `draw_offer`, `draw_cleared`

- [ ] **Step 1:** Write failing tests:
  - A sample of every server message parses. Build the samples from the types exported by `backend1/protocol.ts` (`import type`), so `typecheck` fails if the two drift apart.
  - Old-style `game_over { winner }` still parses, with `reason: null`.
  - `state_synced` replaces `fens` and `moves` and clears `pending`, both when the server has the pending move and when it does not.
  - `move_rejected` drops the pending move at once.
  - Any confirmed move clears `drawOffer`.
- [ ] **Step 2:** Run `bun test`. Expected: FAIL.
- [ ] **Step 3:** Implement. If the backend type import breaks the Next build, move the contract test outside `src` with its own `tsconfig`; do not copy the types.
- [ ] **Step 4:** Add the frontend test step to CI, between lint and build. Run typecheck, lint, tests and build. Expected: PASS.
- [ ] **Checkpoint:** report results and stop.

### Task 6: Frontend resume, results, resign and draw

Fixes the client half of 8 and 17.

**Files:**
- Modify: `frontend/src/lib/useGameSocket.ts`, `frontend/src/lib/useGameSession.ts`, `frontend/src/lib/gameModel.ts`, `frontend/src/components/game/{PlayScreen,GameControls,GameResult,PlayerPanel,ConnectionIndicator}.tsx`
- Create: `frontend/src/lib/resumeToken.ts`, `frontend/src/components/game/GameResult.test.ts`

**Interfaces:**
- Consumes: Task 5.
- Produces:
  - `resumeToken.ts`: `load(): string | null`, `save(token: string): void`, `clear(): void`, using `sessionStorage`
  - `useGameSession` adds `resign`, `offerDraw`, `acceptDraw`, `declineDraw`
  - `ConnectionStatus` adds `"replaced"`
  - `summarizeResult(outcome, playerColor): ResultSummary`

- [ ] **Step 1:** Write failing tests for `summarizeResult`: a win, a loss and a draw for each applicable `Reason`, plus `reason: null`. Draws use the existing `draw` tone.
- [ ] **Step 2:** Implement `summarizeResult`; remove the "This server doesn't report draws yet" note, `analyzeFinalPosition` and `serverWinner`.
- [ ] **Step 3:** Save the token on `init_game`. When a socket opens and a token exists, send `resume` first. Clear it on `game_over` and `resume_failed`; on the latter, return to the lobby with "That game has ended."
- [ ] **Step 4:** On close code 4001, set status `replaced`, do not reconnect, and show "This game is open in another tab" with a "Play here instead" button.
- [ ] **Step 5:** A dropped game shows "Reconnecting…" and keeps the board. It becomes "Connection lost" only when retries run out, with a manual retry.
- [ ] **Step 6:** Replace "Leave game" during play with Resign (keeping the confirmation) and Offer draw. Show an incoming offer with Accept and Decline. Update the copy that says the opponent gets no result.
- [ ] **Step 7:** Use `PlayerPanel`'s existing `status` slot for "Disconnected, 0:27", counting down from `graceMs`.
- [ ] **Step 8:** Cancel search with `cancel_seek`, and start new games on the same socket. Keep the 5 s confirmation timeout as a fallback for lost connections.
- [ ] **Step 9:** Run typecheck, lint, tests and build, then check in two browser windows: checkmate, draw offer, resign, reload mid-game, duplicated tab, closing one window until abandonment, and restarting the backend mid-game.
- [ ] **Checkpoint:** report each result and stop.

### Task 7: Frontend fixes and housekeeping

Fixes 13, 14, 15, and the rest of 18.

**Files:**
- Modify: `frontend/src/components/game/{PlayScreen,MatchmakingPanel}.tsx`, `frontend/next.config.ts`, `frontend/README.md`, `backend1/README.md`, `docs/frontend-backend-requirements.md`
- Create: `frontend/src/app/error.tsx`, `README.md`

- [ ] **Step 1:** Clicking your own piece while viewing an earlier move shows "You're viewing an earlier move. Go back to live to play." While a move is pending, show nothing. Keep the current text only when it really is the opponent's turn.
- [ ] **Step 2:** Close the Moves dialog when `matchMedia` for the `lg` breakpoint starts to match.
- [ ] **Step 3:** Limit `aria-live` to the "Looking for an opponent…" heading and the slow-search note, leaving the timer outside.
- [ ] **Step 4:** Remove the unused `compact` prop.
- [ ] **Step 5:** Add `error.tsx` with a retry button, matching `not-found.tsx`.
- [ ] **Step 6:** Add headers: `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Content-Security-Policy: frame-ancestors 'none'`.
- [ ] **Step 7:** Write a root README covering what the app is, how to run both halves, environment variables and deploy order. Replace the template text in the frontend README. Mark R1–R7 in the requirements doc as done, noting that rematch is deferred if you agreed to that.
- [ ] **Step 8:** Run typecheck, lint, tests and build. In the browser, check steps 1 and 2 at 768 px and 1024 px, and the headers with `curl -I`.
- [ ] **Checkpoint:** report results and stop.

---

## Order

Task 1 → 2 → 3 → 4 → 5 → 6 → 7. Tasks 1 and 2 remove every critical finding and can ship on their own.
