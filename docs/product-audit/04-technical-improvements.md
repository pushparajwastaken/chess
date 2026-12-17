# 04 — Technical Improvements

Guiding rule: **evolve, don't rewrite.** The server-authoritative chess.js core is right; what's missing is a game lifecycle, a validated protocol, and a state-sync model. Everything below is incremental on the existing `backend1/` and `frontend/` packages.

## 1. Architecture weaknesses (from [01](01-repository-analysis.md))

| # | Weakness | Consequence | Evidence |
|---|---|---|---|
| A1 | Unvalidated inbound messages | Remote crash of the whole server with one message [verified] | `GameManager.ts:44, 64` |
| A2 | Games identified by socket, not by id | No reconnection, stale games capture new moves, self-match [verified] | `GameManager.ts:20-22, 48-61` |
| A3 | No game status / lifecycle | Finished games never removed; no resign/draw/timeout/abort | `GameManager.ts`, `Game.ts` |
| A4 | Delta-only sync (move echoes), client-side mirror state | Permanent desync after any missed message; reload loses game | `Game/page.tsx:11, 29-34` |
| A5 | No heartbeat | Half-open sockets; proxy idle timeouts end games | `index.ts:51-64` |
| A6 | Protocol defined twice, untyped | Drift between client and server | `backend1/messages.ts`, `Game/page.tsx:6-8` |
| A7 | Single in-memory process | Restart = all games lost; no horizontal scaling | whole backend |
| A8 | No tests/CI | Every bug above shipped unnoticed | repo |

## 2. Target architecture (incremental)

```
repo/
  packages/protocol/        NEW  zod schemas + TS types for every message, shared by both apps
  backend1/
    index.ts                HTTP + WS bootstrap (keep), add heartbeat + limits
    GameManager.ts          → Lobby/registry: Map<gameId, Game>, Map<playerId, Session>, queues per time control
    Game.ts                 → state machine: waiting → active → finished; clocks; resign/draw/abort
    Session.ts         NEW  playerId, token, current socket (nullable), rate-limit bucket
    protocol.ts        NEW  parse(raw) → typed message | error (uses packages/protocol)
    persistence/       NEW (Phase 3) save finished games
  frontend/src/
    lib/gameClient.ts  NEW  connection manager: backoff reconnect, hello/resume, typed send/receive
    lib/useGame.ts     NEW  useReducer store fed by gameClient; server state + optimistic pending move
    components/chess/  NEW  Board, Clock, MoveList, PlayerStrip, …  (see 03)
    app/game/[id]/     NEW  route per game
```

Introducing `packages/protocol` needs a workspace root (`package.json` with `"workspaces"`) and **one** package manager. Recommendation: **Bun workspaces** (backend already requires Bun) and delete `frontend/package-lock.json`. This is the one structural change in Phase 0; it's small, but it changes how both apps install, so it is listed for explicit approval in [05](05-implementation-roadmap.md) (task P0-04).

### 2.1 Protocol v2 (server is the single source of truth)

Client → server

| type | payload | notes |
|---|---|---|
| `hello` | `{ token?: string }` | first message; server replies `welcome {playerId, token}` and, if the player has an active game, `state` |
| `seek` | `{ timeControl: "1+0" \| "3+2" \| "10+0" }` | idempotent; second seek from same player is ignored |
| `cancel_seek` | — | |
| `create_private` | `{ timeControl }` | → `private_created {gameId, url}` |
| `join` | `{ gameId }` | join private game or resume own game |
| `move` | `{ gameId, uci: "e7e8q", seq }` | UCI string carries promotion; `seq` = ply the client believes it is moving on |
| `resign` / `offer_draw` / `accept_draw` / `decline_draw` / `abort` / `rematch` | `{ gameId }` | |

Server → client

| type | payload |
|---|---|
| `welcome` | `{ playerId, token }` |
| `state` | `{ gameId, fen, moves: string[] (UCI), seq, status, result?, reason?, clocks: {w,b} (ms), turnStartedAt, you: "w"\|"b", players, opponentConnected }` (full snapshot, sent on join/resume/after any rejection) |
| `moved` | `{ gameId, uci, san, seq, fen, clocks }` (delta, includes FEN so the client can verify) |
| `game_over` | `{ gameId, result: "1-0"\|"0-1"\|"1/2-1/2", reason: "checkmate"\|"stalemate"\|"repetition"\|"insufficient"\|"fifty_move"\|"resign"\|"timeout"\|"agreement"\|"abandon"\|"abort" }` |
| `opponent_status` | `{ connected: boolean, graceMsLeft? }` |
| `draw_offered` / `rematch_offered` / `error {code, message, ref?}` |

Rules: every message is validated with zod before touching state; invalid → `error` (never throw); a `move` with wrong `seq` → `error {code:"stale"}` + a fresh `state` (this is the **idempotency and race guard**). Double-clicks and retries cannot apply a move twice.

## 3. Backend improvements

| ID | Change | Detail |
|---|---|---|
| BE-1 | Crash-proof message handling | `try/catch` around the whole handler; zod `safeParse`; reply `error`. Add `process.on("uncaughtException")` logging as a last resort (log + keep serving only if state is consistent; prefer fixing root causes) |
| BE-2 | Game registry by id | `Map<string, Game>` keyed by `crypto.randomUUID()` (or a short 8-char base62 id for URLs); `Map<playerId, gameId>` for lookup; O(1) instead of `games.find` |
| BE-3 | Lifecycle state machine | `waiting → active → finished`; finished games kept 60 s for rematch/PGN, then evicted (later: persisted first) |
| BE-4 | Correct results | Map chess.js `isCheckmate / isStalemate / isThreefoldRepetition / isInsufficientMaterial / isDrawByFiftyMoves` to `result` + `reason`. Use `chess.turn()`; delete `moveCount` |
| BE-5 | Matchmaking fixes | Reject self-match (`pending.playerId !== playerId`); one queue per time control; `cancel_seek`; drop seeks whose socket closed |
| BE-6 | Sessions + reconnection | Player token (128-bit random) issued in `welcome`, stored client-side in `localStorage`. On socket close: mark disconnected, start **grace timer** (e.g. 30 s, or remaining clock if shorter); notify opponent with `opponent_status`; on `hello` with same token, re-attach socket and send `state`. Grace expiry → `game_over reason:"abandon"` (or abort if < 2 plies) |
| BE-7 | Clocks | Server stores `remainingMs` per side + `turnStartedAt`. On move: subtract elapsed, add increment. Timeout detected by a per-game `setTimeout` for the active side **and** checked on every move (whichever first). Clients only display. Lag compensation optional later (cap at 100 ms) |
| BE-8 | Resign / draw / abort / rematch | Simple game-scoped commands; draw offer valid until next move; rematch swaps colours, new game id |
| BE-9 | Heartbeat | `ws` ping every 25 s; terminate if no pong by next tick (standard `ws` pattern). Keeps proxies from idling the connection out |
| BE-10 | Limits | `maxPayload: 4 * 1024`; per-session token bucket (e.g. 20 msgs/s burst, 5/s sustained) → `error rate_limited`, close on abuse; max 1 active game + 1 seek per player |
| BE-11 | Logging | Replace `console.log("Inside move")` with structured JSON logs (level, gameId, playerId, event); no per-move info logs in production; error logs include stack |
| BE-12 | Health/readiness | `/health` adds `{games, sockets, uptimeS}`; add graceful shutdown on SIGTERM (stop accepting, notify players "server restarting", close) |
| BE-13 | Persistence (Phase 3) | Postgres with a migration tool (e.g. Drizzle). Persist **only finished games** at first (id, players, time control, PGN, result, reason, timestamps). Active-game state stays in memory; this keeps the hot path simple. Revisit Redis only if multi-instance is needed |

Concurrency note: Node/Bun handle each message to completion on one thread, so classic data races don't occur inside one process. The real races are **logical**: duplicate `init_game` (self-match), moves arriving after game end, a move and a resign or flag in the same tick, a reconnect racing a grace-period expiry. The `seq` check plus the explicit `status` check at the start of every command handles all of them.

Scaling: one Bun process comfortably holds thousands of idle sockets, and chess.js validation is microseconds per move. A single instance should serve the realistic target of this project (hundreds of concurrent games). **Do not** build multi-instance infrastructure now; measure first (see §6). If it's ever needed: sticky routing by gameId plus Redis for sessions/queues.

## 4. Frontend improvements

| ID | Change | Detail |
|---|---|---|
| FE-1 | `gameClient` connection manager | Replace `useSocket` (`Hooks/useSocket.ts`). Exponential backoff with jitter (0.5 s → 8 s cap); sends `hello {token}` on every (re)connect; exposes `status: connecting\|open\|reconnecting\|offline`; never throws on missing env, renders a configuration error instead |
| FE-2 | Server-driven store | `useReducer` store whose canonical state is the last server `state` + applied `moved` deltas (verify FEN; on mismatch request `state`). One optional `pending` optimistic move. No independent long-lived `Chess()` mirror; a local chess.js instance is used only to compute legal moves for highlighting |
| FE-3 | Route per game | `/play` (lobby) and `/game/[id]`; reload or shared link resumes via `join`. Retire `/Game` (redirect) |
| FE-4 | Board component | Pure: props `fen, orientation, legalMoves, lastMove, check, onMove`. Pointer events for drag, CSS transforms for animation, `React.memo` on squares keyed by piece so only changed squares re-render |
| FE-5 | Promotion | Detect pawn-to-last-rank locally → show picker → send UCI with suffix |
| FE-6 | Remove page-module coupling | `ChessBoard.tsx:2` imports from a route; protocol constants come from `packages/protocol` |
| FE-7 | Hygiene | Remove `console.log`s; fix metadata; remove `Arial` override; delete unused SVGs/1.47 MB PNG; `next/image` or CSS for remaining images (fixes both lint warnings) |
| FE-8 | Error/empty/loading | `app/error.tsx`, `app/not-found.tsx`, skeleton board, "game not found / already finished" state |

## 5. Security improvements

| Risk | Current | Fix |
|---|---|---|
| Remote DoS via malformed JSON | **2 crash paths [verified]** | BE-1 |
| Message flooding / huge payloads | none / 100 MiB default | BE-10 |
| Impersonation in a game | socket identity only; no reconnection either | random player token (BE-6); tokens never logged; constant-time compare not needed (lookup by map key) but tokens must be unguessable (≥128 bits from `crypto.getRandomValues`) |
| Origin bypass by non-browser clients | allowed (`index.ts:21`) | acceptable; origin is not an auth mechanism. Document that authorisation comes from tokens |
| Transport | depends on deployment | require `wss://` in production (`NEXT_PUBLIC_WS_URL` validated at build: must start with `wss://` when `NODE_ENV=production`) |
| Web headers | none configured | `next.config.ts` `headers()`: CSP (`connect-src` limited to the WS origin), `X-Content-Type-Options`, `Referrer-Policy`, `frame-ancestors 'none'` |
| Future auth | n/a | when accounts arrive, use a maintained library (e.g. Auth.js / Better Auth / Supabase Auth) and short-lived signed WS tickets; never hand-roll password storage |
| Dependency hygiene | `@types/bun: latest` (unpinned); two lockfiles | pin versions, one lockfile, Dependabot/Renovate, `bun audit`/`npm audit` in CI |
| Chat (if ever) | n/a | out of scope until moderation exists |

## 6. Performance

### Current measurements (scratch build)
- Built client JS for the whole app: **~684 KB raw / ~191 KB gzip across 10 chunks** (`.next/static/chunks`). Most of it is the Next/React runtime; app code is tiny.
- Landing hero image: **1.47 MB** PNG, served unoptimised via `<img>` (lint warns at `page.tsx:14`). This is the single largest page-weight item.
- Board: 64 divs, full re-render of the board on every move (new `board` array) — negligible at this size, but will matter with drag animation at 60 fps.

### Likely bottlenecks (going forward)
1. Re-rendering the whole board and side panel on each clock tick → isolate the clock in its own component using `requestAnimationFrame`/`setInterval` with local state.
2. Drag rendering through React state → move the dragged piece with a CSS transform via ref, commit state only on drop.
3. Stockfish (Phase 4) on the main thread → always run in a Web Worker; lazy-load the WASM only on the analysis route.
4. Server: per-move `JSON.stringify` + chess.js — trivial; the risk is unbounded memory from never-evicted games (BE-3).

### Targets
| Metric | Target |
|---|---|
| Landing LCP (4G, mid-range phone) | < 1.8 s |
| Game route JS (gzip, first load) | < 200 KB; analysis/engine code split out |
| INP on board interactions | < 100 ms |
| Drag frame rate | 60 fps on a mid-range phone |
| Move round-trip (same region) | p50 < 80 ms, p95 < 150 ms |
| Server handling per message | p99 < 5 ms |
| Reconnect after transient drop | state restored < 3 s after network returns |
| Memory per finished game after eviction | 0 (no leak over a 1 h soak test) |

## 7. Testing strategy

Current state: **no tests of any kind**, no CI.

| Layer | Tool | Scope |
|---|---|---|
| Rules & results | `bun test` (backend) | result mapping for every termination reason; promotion (all 4 pieces, with/without capture); castling rights; en passant; illegal and out-of-turn moves rejected with `error` |
| Protocol | `bun test` + zod | every schema accepts valid / rejects invalid; **fuzz**: 10k random JSON values (incl. `null`, arrays, numbers, deep objects) must never crash the handler |
| Game lifecycle | `bun test` with fake timers | seek/cancel, self-match blocked, abort window, resign, draw offer/accept/decline/expire, timeout, grace-period abandon, rematch, eviction |
| WebSocket integration | `bun test` starting the real server on a random port with `ws` clients | the 8 scenarios already scripted for this audit become regression tests; reconnect with token; two simultaneous seeks; 100 concurrent games smoke |
| Frontend units | Vitest + React Testing Library | reducer (state/moved/rejected/resync), Board click & keyboard flows, promotion picker, clock formatting |
| End-to-end | Playwright, **two browser contexts** in one test | full game to checkmate; promotion; Black orientation; resign; draw; network offline/online (`context.setOffline`) and reload mid-game; mobile viewport screenshots |
| Visual/responsive | Playwright screenshots at 375, 768, 1280, 1920 px | game screen, lobby, landing |
| Production smoke | post-deploy script | `/health`, WS connect over `wss://` from the real frontend origin, rejected from a foreign origin |
| CI | GitHub Actions | typecheck → lint → unit → integration → build → e2e (on PR) |

### High-risk scenarios that must pass before release
1. Malformed / `null` / oversized / flood messages never crash or stall the server.
2. Double-click "Play" never creates a self-game.
3. Promotion to Q, R, B, N works for both colours, including capture-promotion.
4. Stalemate, threefold, insufficient material and 50-move end the game as a draw with the right reason.
5. Opponent closes the tab → you see a countdown → you win by abandonment after grace; if they return in time the game continues with identical FEN and clocks.
6. Reload mid-game restores the exact position, move list, clocks and orientation.
7. Move and resign (or move and flag) sent in the same 10 ms → exactly one outcome, both clients agree.
8. A player who finishes a game can immediately start and play another in the same tab.
9. Clock correctness: a 3+2 game's clocks on both clients match the server within 100 ms at every move.
10. A 1-hour soak with 200 bot games shows flat memory.
