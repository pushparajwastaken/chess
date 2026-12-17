# 05 — Implementation Roadmap

## Phase structure and why it differs from the brief

The brief proposed Foundation → Visual → Core Gameplay → Player → Advanced. Two dependencies in the actual code change that order:

1. **The redesigned game screen needs data the server doesn't send yet** (opponent, clocks, move list, result reason, connection status). Building the visual game screen before protocol v2 would mean building it twice.
2. **Board interactions are part of the board redesign**, not a later step: the board component is rewritten once with drag, highlights, promotion and animation.

So:

| Phase | Theme | Outcome |
|---|---|---|
| **0 — Foundation** | Stop crashes, fix broken rules, one toolchain, tests + CI, protocol v2 skeleton | A game can always be finished correctly; regressions are caught |
| **1 — Design system & board** | Tokens, fonts, components, new Board, landing + lobby | Looks and feels like a product; board interactions are first-class |
| **2 — Multiplayer core & game screen** | Lifecycle, reconnection, clocks, controls, game-over, private links, full game-screen layout (desktop/tablet/mobile) | A reliable, complete online game |
| **3 — Player experience** | Guest identity → persistence → history/PGN → settings → accounts/ratings/profiles | Reasons to come back |
| **4 — Advanced** | Analysis (Stockfish WASM), play vs computer, FEN/PGN import, puzzles (evaluate) | Depth |

Legend — Priority: **P0** must-have for any release · **P1** needed for the first polished release · **P2** soon after · **P3** later/optional. Complexity: Low (< 0.5 day), Medium (0.5–2 days), High (> 2 days), for one developer familiar with the code.

**First polished release = Phase 0 + 1 + 2.**

---

## Phase 0 — Foundation

### P0-01 · Crash-proof message handling
P0 · Low · Deps: — · Files: `backend1/GameManager.ts`
- **Do:** wrap the handler in try/catch; reject non-object messages and missing/invalid payloads with an `error` reply.
- **Accept:** sending `null`, `[]`, `42`, `{"type":"move"}`, `{"type":"move","payload":{}}` never terminates the process; each gets an `error` reply.
- **Tests:** WS integration test for each payload; fuzz test with 10k random JSON values.

### P0-02 · Block self-match and duplicate seeks
P0 · Low · Deps: — · Files: `backend1/GameManager.ts`, `frontend/src/app/Game/page.tsx`
- **Do:** ignore `init_game` from the socket that is already pending or already in an active game; disable the Play button and show "Searching…" after click.
- **Accept:** double `init_game` from one socket creates no game; UI cannot send two.
- **Tests:** integration (one socket, two seeks → no `init_game` reply); UI test for disabled state.

### P0-03 · Correct game results (draws) and finished-game cleanup
P0 · Low · Deps: — · Files: `backend1/Game.ts`, `backend1/GameManager.ts`
- **Do:** map chess.js end states to `result` + `reason`; replace `moveCount` with `chess.turn()`; mark game finished and remove it from routing; reject moves to finished games.
- **Accept:** stalemate → `1/2-1/2, stalemate`; checkmate → correct side; a player who finished can play a new game in the same tab [B6 fixed].
- **Tests:** unit test per termination reason using FEN setups; integration "game, then second game same socket".

### P0-04 · One toolchain + workspace + shared protocol package  ⚠ structural change — needs approval
P0 · Medium · Deps: — · Files: new root `package.json`, `packages/protocol/*`, delete `frontend/package-lock.json`, `backend1/messages.ts`, `frontend/src/app/Game/page.tsx:6-8`, `frontend/src/Components/ChessBoard.tsx:2`
- **Do:** Bun workspaces; `packages/protocol` exports zod schemas + types for v1 messages (v2 added in P0-08); both apps import it; add `typescript` + `typecheck` script to backend.
- **Accept:** `bun install` at root installs both apps; one lockfile; no protocol constant is defined twice; both apps typecheck.
- **Tests:** schema unit tests; CI typecheck.

### P0-05 · Promotion end to end (minimal)
P0 · Low · Deps: — · Files: `frontend/src/Components/ChessBoard.tsx`, `backend1/Game.ts`
- **Do:** detect pawn to last rank on the client; minimal picker (Q/R/B/N); send `promotion`. (Styled picker comes in P1-06.)
- **Accept:** both colours can promote to each piece, incl. capture-promotion; both boards show the promoted piece.
- **Tests:** integration (already scripted in the audit probe); Playwright two-context promotion test.

### P0-06 · Board orientation for Black + reselect/deselect
P0 · Low · Deps: — · Files: `frontend/src/app/Game/page.tsx`, `frontend/src/Components/ChessBoard.tsx`
- **Do:** store `color` from `init_game`; render ranks/files reversed for Black; clicking another own piece reselects; clicking the selected piece deselects; highlight selected square.
- **Accept:** Black sees own pieces at the bottom; clicking e2 then d2 selects d2 without sending a move.
- **Tests:** RTL test for orientation and selection logic.

### P0-07 · Heartbeat + payload limits + structured logging
P0 · Low · Deps: — · Files: `backend1/index.ts`, `backend1/GameManager.ts`
- **Do:** ping/pong every 25 s with termination of dead sockets; `maxPayload` 4 KB; simple per-socket rate limit; replace debug `console.log`s with a small JSON logger.
- **Accept:** a 3-minute idle game behind a proxy stays connected; a 1 MB message closes only that socket; no per-move info logs.
- **Tests:** integration with fake timers for heartbeat; oversized and flood tests.

### P0-08 · Protocol v2: game ids, full `state` snapshot, `seq`
P0 · Medium · Deps: P0-03, P0-04 · Files: `packages/protocol`, `backend1/*`, `frontend/src/app/Game/page.tsx`
- **Do:** `Map<gameId, Game>`; server sends `state` (FEN, UCI moves, seq, status, you) on start and after any rejection; moves carry `seq`; stale `seq` → `error stale` + `state`; client renders from server state.
- **Accept:** duplicated/stale move messages never apply twice; a client whose board was corrupted on purpose is corrected by the next `state`.
- **Tests:** unit for seq handling; integration "send same move twice"; client reducer tests.

### P0-09 · Test harness + CI
P0 · Medium · Deps: P0-04 · Files: `.github/workflows/ci.yml`, `backend1/**/*.test.ts`, `frontend/vitest.config.ts`, `frontend/e2e/*`
- **Do:** `bun test` (backend), Vitest + RTL (frontend), Playwright with two contexts; CI order: typecheck → lint → unit → integration → build → e2e.
- **Accept:** CI runs on every PR; the 8 audit scenarios exist as passing regression tests.
- **Tests:** this is the test infrastructure.

### P0-10 · Config & hygiene
P1 · Low · Deps: — · Files: `frontend/src/Hooks/useSocket.ts`, `frontend/src/app/layout.tsx`, `frontend/src/app/globals.css`, `frontend/public/*`, `frontend/next.config.ts`
- **Do:** missing `NEXT_PUBLIC_WS_URL` → visible error state, not a throw; enforce `wss://` in production builds; real metadata; remove Arial override, unused SVGs, debug logs; basic security headers.
- **Accept:** build without the env var shows a configuration message; lint has 0 warnings.
- **Tests:** unit test for env validation; lint in CI.

---

## Phase 1 — Design system & board

### P1-01 · Design tokens, fonts, base styles
P1 · Low · Deps: P0-10 · Files: `frontend/src/app/globals.css`, `frontend/src/app/layout.tsx`
- **Do:** Nocturne tokens as Tailwind 4 `@theme` (colours, radius, spacing, shadows, board themes); Fraunces + Geist + Geist Mono; focus ring; reduced-motion base.
- **Accept:** no hard-coded hex/Tailwind palette colours in components (lint rule or grep check); contrast AA verified for text tokens.
- **Tests:** visual snapshot of a token page; automated contrast check (axe).

### P1-02 · UI component library
P1 · Medium · Deps: P1-01 · Files: `frontend/src/components/ui/*`
- **Do:** Button, IconButton, Panel, Segmented, Dialog, Toast, Tooltip, Skeleton, Avatar, Badge; Lucide icons.
- **Accept:** keyboard operable, focus-visible, disabled/loading states; each used at least once.
- **Tests:** RTL interaction tests; axe on a components preview route (dev only).

### P1-03 · Board component rewrite (render + click)
P1 · Medium · Deps: P0-06, P0-08, P1-01 · Files: `frontend/src/components/chess/Board.tsx` (replaces `Components/ChessBoard.tsx`)
- **Do:** pure component from FEN; responsive square sizing; coordinates; orientation; selection, legal dots, capture rings, last-move and check highlights; SVG pieces.
- **Accept:** board fills its container at any size from 300 px to 900 px without seams; only changed squares re-render (React profiler).
- **Tests:** RTL for highlights and click flows; screenshot at 3 sizes.

### P1-04 · Drag-and-drop + animation + optimistic moves
P1 · Medium · Deps: P1-03 · Files: `frontend/src/components/chess/Board.tsx`, `frontend/src/lib/useGame.ts`
- **Do:** Pointer Events drag (mouse/touch/pen), snap-back, opponent-move slide (160 ms), capture fade, illegal-drop shake; optimistic apply with rollback to server state.
- **Accept:** 60 fps drag on a mid-range phone (Chrome DevTools throttling profile); rejected optimistic move rolls back within one frame of the server reply.
- **Tests:** Playwright drag test (desktop + mobile emulation); reducer rollback unit test.

### P1-05 · Keyboard & screen-reader support for the board
P1 · Medium · Deps: P1-03 · Files: `frontend/src/components/chess/Board.tsx`
- **Do:** `role="grid"`, arrow-key navigation, Enter/Space to select/move, `aria-live` move announcements.
- **Accept:** a full game is playable with the keyboard only; axe shows no violations on the game route.
- **Tests:** Playwright keyboard-only game; axe in CI.

### P1-06 · Promotion picker (styled) + sounds
P1 · Low · Deps: P1-03, P0-05 · Files: `frontend/src/components/chess/PromotionPicker.tsx`, `frontend/src/lib/sound.ts`, `frontend/public/sounds/*`
- **Do:** picker over target file with keyboard support; move/capture/check/castle/start/end sounds (small OGG/MP3 files), mute toggle stored in localStorage.
- **Accept:** picker opens/cancels correctly for both orientations; sound plays once per event and respects mute.
- **Tests:** RTL for picker; unit for sound event mapping.

### P1-07 · Landing page redesign
P1 · Low · Deps: P1-02 · Files: `frontend/src/app/page.tsx`
- **Do:** hero per 03 §6 with CSS-rendered board; remove 1.47 MB image; CTAs "Play now" / "Play a friend".
- **Accept:** LCP < 1.8 s on throttled 4G (Lighthouse); no images > 50 KB on the page.
- **Tests:** Lighthouse CI budget; screenshot at 375/1280 px.

### P1-08 · Lobby (`/play`) with time controls and searching state
P1 · Medium · Deps: P1-02, P0-08 (time controls functional after P2-03) · Files: `frontend/src/app/play/page.tsx`, `backend1/GameManager.ts`
- **Do:** time-control tiles; searching state with elapsed time + cancel (`cancel_seek`); per-time-control queues on the server.
- **Accept:** cancel removes you from the queue; two players choosing different controls are not paired.
- **Tests:** integration for queues/cancel; Playwright lobby flow.

---

## Phase 2 — Multiplayer core & game screen

### P2-01 · Route per game + sessions + reconnection with grace period
P0 · High · Deps: P0-08 · Files: `backend1/Session.ts` (new), `backend1/GameManager.ts`, `frontend/src/lib/gameClient.ts` (new, replaces `Hooks/useSocket.ts`), `frontend/src/app/game/[id]/page.tsx`
- **Do:** `hello/welcome` with player token in localStorage; client backoff reconnect; `/game/[id]` resumes via `join`; server grace timer (30 s) with `opponent_status`; abandonment ends game.
- **Accept:** reload mid-game restores FEN, moves, clocks, orientation in < 3 s; opponent sees countdown; expiry → win by abandonment; return in time → play continues.
- **Tests:** integration with fake timers (disconnect/resume/expire); Playwright `setOffline` + reload scenarios.

### P2-02 · Resign, draw offer, abort, rematch
P1 · Medium · Deps: P0-08 · Files: `backend1/Game.ts`, `packages/protocol`, `frontend/src/components/chess/GameControls.tsx`
- **Do:** commands per 04 §2.1; inline two-step confirm for resign; abort allowed before each side's first move; rematch swaps colours.
- **Accept:** each command produces exactly one consistent `game_over` on both clients; draw offer expires on next move.
- **Tests:** unit per command; integration "move + resign same tick".

### P2-03 · Server-authoritative clocks
P1 · Medium · Deps: P0-08, P2-01 · Files: `backend1/Game.ts`, `frontend/src/components/chess/Clock.tsx`
- **Do:** remainingMs + increment; timeout timer; clocks in every `state`/`moved`; client interpolates locally; low-time styling.
- **Accept:** clocks on both clients within 100 ms of server at each move; flag ends the game `reason: timeout` (or draw if opponent has insufficient material).
- **Tests:** unit with fake timers (increment, timeout, timeout-vs-insufficient-material); e2e 1+0 game flag.

### P2-04 · Full game-screen layout (desktop / tablet / mobile)
P1 · High · Deps: P1-03, P1-02, P2-02, P2-03 · Files: `frontend/src/app/game/[id]/page.tsx`, `frontend/src/components/chess/{PlayerStrip,MoveList,CapturedPieces,ConnectionBadge}.tsx`
- **Do:** layouts per 03 §7; move list with click-to-preview (does not affect live game); captured pieces with material diff; connection badge.
- **Accept:** no scroll needed to play at 375×667, 768×1024, 1280×800, 1920×1080; board is the largest element at all sizes.
- **Tests:** Playwright screenshots at 4 viewports; RTL for move list navigation.

### P2-05 · Game-over dialog
P1 · Low · Deps: P2-02, P1-02 · Files: `frontend/src/components/chess/GameResultDialog.tsx`
- **Do:** result, reason, Rematch / New game / Download PGN; dismissible to view final board.
- **Accept:** correct copy for all 11 reasons; PGN downloads and re-imports in a standard tool.
- **Tests:** RTL per reason; unit PGN contents.

### P2-06 · Private game via link
P1 · Medium · Deps: P2-01 · Files: `backend1/GameManager.ts`, `frontend/src/app/play/page.tsx`, `frontend/src/app/game/[id]/page.tsx`
- **Do:** `create_private` → shareable `/game/[id]` with copy button; first visitor who isn't the creator joins; expires after 10 min unjoined.
- **Accept:** two browsers can start a private game in < 5 s; a third visitor sees "game full" (spectating is P3).
- **Tests:** integration; Playwright two-context link flow.

### P2-07 · Board/piece theme + sound settings (local)
P2 · Low · Deps: P1-01, P1-06 · Files: `frontend/src/components/SettingsPanel.tsx`
- **Do:** theme (Slate/Walnut/Ink), coordinates, sound, animation on/off in localStorage.
- **Accept:** settings persist across reloads and apply without re-render glitches.
- **Tests:** RTL.

### P2-08 · Deployment hardening
P1 · Medium · Deps: P0-07, P2-01 · Files: `backend1/Dockerfile` (or host config), `backend1/index.ts`, docs
- **Do:** documented production setup (frontend host + backend host with WebSocket support and `wss`); graceful SIGTERM; health with counts; error monitoring (e.g. Sentry free tier) on both apps; post-deploy smoke script.
- **Accept:** deploy from a clean checkout following the doc; smoke script passes against production; a thrown error appears in monitoring.
- **Tests:** smoke script in CI after deploy.

---

## Phase 3 — Player experience

### P3-01 · Guest identity (display name)
P1 · Low · Deps: P2-01 · Files: `frontend/src/app/play/page.tsx`, `backend1/Session.ts`
- **Accept:** chosen or generated name (e.g. "Quiet Rook 42") shown to opponent; profanity-filtered; persists via token.
- **Tests:** unit for name validation; integration names shown in `state`.

### P3-02 · Persistence of finished games
P2 · Medium · Deps: P2-05 · Files: `backend1/persistence/*`, migrations
- **Do:** Postgres + migrations; save PGN + metadata at game end; `/games/:id` REST read endpoint.
- **Accept:** finished games survive restarts; persistence failure never blocks ending a game (logged + retried).
- **Tests:** integration against a test DB (Docker); failure-path test.

### P3-03 · Match history + replay
P2 · Medium · Deps: P3-02, P3-01 · Files: `frontend/src/app/history/page.tsx`, `frontend/src/app/game/[id]/page.tsx` (replay mode)
- **Accept:** list of your games by token; opening one shows a replayable board.
- **Tests:** API integration; Playwright replay navigation.

### P3-04 · Accounts (optional upgrade from guest)
P2 · High · Deps: P3-02 · Files: auth library integration, `frontend/src/app/(auth)/*`
- **Do:** maintained auth library; claim guest games on sign-up; WS auth via short-lived ticket.
- **Accept:** sign in on a second device and see the same history; guest play remains available.
- **Tests:** auth flow e2e; ticket expiry tests.

### P3-05 · Ratings (Glicko-2) + profile + stats
P2 · High · Deps: P3-04 · Files: `backend1/rating.ts`, `frontend/src/app/u/[name]/page.tsx`
- **Accept:** rated games update ratings once (idempotent per game id); profile shows rating, W/D/L, recent games.
- **Tests:** unit for Glicko-2 against reference values; idempotency test.

### P3-06 · Spectating
P3 · Medium · Deps: P2-01 · Files: `backend1/Game.ts`, `frontend/src/app/game/[id]/page.tsx`
- **Accept:** third visitor to a game URL watches live, read-only.
- **Tests:** integration.

---

## Phase 4 — Advanced

### P4-01 · Post-game analysis (Stockfish WASM in a Web Worker)
P2 · High · Deps: P2-05 (works from local PGN; better with P3-02) · Files: `frontend/src/app/analysis/[id]/page.tsx`, `frontend/src/lib/engine.worker.ts`
- **Accept:** eval bar + best line for each position; engine code lazy-loaded only on this route; main thread stays responsive (INP < 100 ms).
- **Tests:** worker unit with a known mate-in-1 FEN; bundle-size check that main routes don't include the engine.

### P4-02 · Mistake classification / accuracy
P3 · Medium · Deps: P4-01
- **Accept:** each move labelled (best/good/inaccuracy/mistake/blunder) by centipawn-loss thresholds; documented thresholds.
- **Tests:** unit on a reference game.

### P4-03 · Play vs computer
P2 · Medium · Deps: P4-01 engine worker · Files: `frontend/src/app/play/computer/page.tsx`
- **Accept:** 5 strength levels; works offline after first load; uses the same Board.
- **Tests:** Playwright game vs level 1 to completion.

### P4-04 · FEN/PGN import + board editor
P3 · Medium · Deps: P1-03
- **Accept:** paste PGN/FEN → analysis board; invalid input shows a precise error.
- **Tests:** unit for parse errors.

### P4-05 · Opening identification
P3 · Low · Deps: P2-04 · Files: small ECO dataset (check licence) in `frontend/src/lib/openings.ts`
- **Accept:** opening name shown in the move panel after recognised sequences.
- **Tests:** unit on known lines.

### P4-06 · Puzzles / opening explorer / variants
P3 · High · Deps: accounts, data sources — **evaluate only**, do not build in this roadmap.

---

## Recommended implementation sequence (first polished release)

```
P0-01 → P0-02 → P0-03 → P0-05 → P0-06 → P0-07     (each < 0.5 day; ship as a "stability" release)
P0-04 → P0-09 → P0-08 → P0-10                       (toolchain, tests, protocol v2)
P1-01 → P1-02 → P1-03 → P1-04 → P1-06 → P1-05       (design system + board)
P1-07, P1-08                                        (landing, lobby)
P2-01 → P2-02 → P2-03 → P2-04 → P2-05 → P2-06 → P2-08 → P2-07
```

Rough effort for the first polished release: **~4–6 weeks for one developer**, or ~3 weeks for two working in parallel (frontend: P1-*; backend: P0-08, P2-01..03).

## Items needing your decision before implementation

Your planning rules ask that deferrals and structural changes be listed explicitly and approved. They are:

1. **P0-04 (workspace + shared protocol package + Bun-only toolchain).** A structural change. Alternative: keep two packages and duplicate a typed `protocol.ts` file in each, with a CI check that they match.
2. **Proposed deferrals out of the first polished release:** accounts and ratings (P3-04/05), persistence (P3-02), analysis and engine (Phase 4), spectating (P3-06), puzzles/explorer/variants (P4-06, evaluate only). Rationale: none of them is needed to play a complete, reliable game, and each depends on Phase 2.
3. **Hosting target for the backend.** The repo doesn't specify one; P2-08 depends on it.
