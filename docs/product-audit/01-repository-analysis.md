# 01 — Repository Analysis

_Audit date: 2026-12-12 · Commit audited: `196a40e` (branch `main`, clean tree)_

## How this audit was done

- Every tracked text file was read in full (27 files; ~400 lines of application code).
- A throw-away copy of the repo (`git archive HEAD`) was installed and exercised **outside the repository** in a session scratch folder. No file in the repo was changed and no dependency was installed in the repo.
- Static checks on the copy: frontend `tsc --noEmit` **pass**, backend `tsc --noEmit` **pass**, `eslint` **0 errors / 2 warnings**, `next build` **pass**.
- Runtime probes: the backend was started from the copy and driven by a scripted WebSocket client (two to three simulated players). Every finding marked **[verified]** below was reproduced; findings marked **[static]** come from reading the code.

Evidence legend: `file:line` refers to the repo at `196a40e`.

---

## 1. What the project is

A two-package monorepo with no root tooling:

| Package | Stack | Purpose |
|---|---|---|
| `backend1/` | Bun runtime, `ws` 8, `chess.js` 1.4.0, TypeScript (no build step; Bun runs `.ts` directly) | Single-process WebSocket server: anonymous matchmaking + server-side move validation |
| `frontend/` | Next.js 16.2.12 (App Router, Turbopack), React 19.2, Tailwind CSS 4, `chess.js` 1.4.0 | Landing page + one game page |

There is **no database, no authentication, no REST API (besides `/health`), no tests, no CI, and no deployment configuration** (no Dockerfile, `vercel.json`, Procfile, or GitHub workflow). READMEs mention Vercel for the frontend; the backend host is unspecified.

### File map (all application code)

```
backend1/
  index.ts          69 lines  HTTP server (/health, CORS) + WebSocketServer w/ origin check
  GameManager.ts    69 lines  matchmaking queue (single pendingUser), message routing
  Game.ts           87 lines  one game: chess.js instance, turn check, broadcast, game over
  messages.ts        3 lines  message type constants
  env.example                 PORT, FRONTEND_ORIGIN, ALLOWED_ORIGINS
frontend/src/
  app/layout.tsx    33 lines  root layout, Geist fonts, default "Create Next App" metadata
  app/page.tsx      35 lines  landing page (image + "Play Online" button → /Game)
  app/Game/page.tsx 79 lines  game screen: socket, local chess.js mirror, Play button
  app/globals.css   26 lines  Tailwind import + light/dark CSS vars
  Components/ChessBoard.tsx 74 lines  8×8 grid of clickable divs, click-to-move
  Hooks/useSocket.ts 28 lines  opens one WebSocket on mount, no reconnect
frontend/public/    12 piece PNGs (5–11 KB each), chessboard.png (1.47 MB), unused Next/Vercel SVGs
```

---

## 2. Architecture and data flow

```
Browser (Next.js page /Game)                       Bun process (backend1)
 ┌─────────────────────────────┐   ws(s)://   ┌──────────────────────────────────┐
 │ useSocket() → new WebSocket ├──────────────► wss 'connection' → GameManager     │
 │ Game page: local Chess()    │              │   .users[]   (unused besides push)│
 │ ChessBoard: click from,to   │ {move}       │   .pendingUser (1 global slot)    │
 │   → send MOVE               ├──────────────►   .games[]   (linear search)      │
 │ on MOVE: chess.move(payload)◄──────────────┤ Game.makeMove → chess.js validate │
 │ on GAME_OVER: console.log   ◄──────────────┤   broadcast MOVE / GAME_OVER      │
 └─────────────────────────────┘              └──────────────────────────────────┘
```

All state is **in memory in one process**. Restarting or crashing the process ends every game.

### Wire protocol (complete)

| Direction | `type` | Payload | Source |
|---|---|---|---|
| C→S | `init_game` | none | `Game/page.tsx:64-68` |
| S→C | `init_game` | `{ color: "white" \| "black" }` | `Game.ts:18-34` |
| C→S | `move` | `{ move: { from, to, promotion? } }` | `ChessBoard.tsx:36-46` |
| S→C | `move` | `{ from, to, promotion? }` (echo of client input) | `Game.ts:64-70` |
| S→C | `game_over` | `{ winner: "white" \| "black" }` | `Game.ts:73-85` |
| S→C | `error` | `{ message: "Invalid JSON" }` (only for unparsable JSON) | `GameManager.ts:35-40` |

Notably absent: game id, sequence number, FEN, clocks, opponent info, any error for illegal moves, any disconnect message, resign/draw messages.

### Key user flow, traced end to end

1. `/` → "Play Online" → `router.push("/Game")` (`page.tsx:6-8`).
2. `/Game` mounts → `useSocket` opens `NEXT_PUBLIC_WS_URL`; until `onopen` the page renders `Connecting....` (`Game/page.tsx:47`).
3. "Play" sends `init_game`. Server: if `pendingUser` is empty, the socket waits; otherwise a `Game` is created, player who waited longest is white (`GameManager.ts:48-54`). **No "waiting for opponent" state is shown**; the Play button stays visible until `init_game` arrives (`Game/page.tsx:59`).
4. Click square A, then square B → `move` sent; selection cleared regardless of outcome (`ChessBoard.tsx:30-49`). No local legality check, no highlight.
5. Server checks turn by `moveCount` parity (`Game.ts:46-52`), validates with `chess.js` (`Game.ts:54-59`), echoes the move to both sockets.
6. Each client applies the echo to its own `Chess()` and re-renders (`Game/page.tsx:29-34`).
7. On game over the server sends `game_over`; the client only logs it (`Game/page.tsx:35-37`). There is no way to start another game without reloading.

---

## 3. WebSocket lifecycle

| Stage | Behaviour | Evidence |
|---|---|---|
| Handshake | `verifyClient` allows listed origins **and any request without an `Origin` header** (non-browser clients) | `index.ts:20-23, 51-56` |
| Connect | socket pushed into `users[]`; `message` handler attached | `GameManager.ts:14-17` |
| Message | `JSON.parse` in try/catch; everything after is unguarded | `GameManager.ts:29-67` |
| Close | socket removed from `users`, **any game containing it is deleted**, pending slot cleared | `GameManager.ts:18-27` |
| Heartbeat | none (no ping/pong, no idle detection) | — |
| Reconnect | none on client or server; a closed socket leaves the page in `Connecting....` forever | `useSocket.ts:19-21` |
| Limits | `ws` defaults (100 MiB max payload), no rate limiting, no per-socket state | `index.ts:51` |

---

## 4. Chess engine and rules

The backend is **authoritative for move legality**: every move goes through `chess.js` `move()`, which implements castling, en passant, check, checkmate, stalemate, threefold repetition, insufficient material and the 50-move rule. That is the strongest part of the codebase.

Rule-level defects:

| # | Defect | Evidence | Status |
|---|---|---|---|
| R1 | **Promotion is impossible from the UI.** The client never sends `promotion`; chess.js rejects a pawn move to the last rank without it. The same move with `promotion:"q"` is accepted. | `ChessBoard.tsx:36-46`, `Game.ts:55` | **[verified]** |
| R2 | **Every draw is announced as a win.** `isGameOver()` is true for stalemate/repetition/insufficient material/50-move, and the winner is derived from whose turn it is. A stalemate probe returned `{"winner":"white"}`. | `Game.ts:73-74` | **[verified]** |
| R3 | Turn check uses a separate `moveCount` counter instead of `board.turn()` — duplicate state that can drift if the code changes. | `Game.ts:10, 46-52, 61` | [static] |
| R4 | No resignation, draw offer, flag (time loss) or abort — `game_over` can only come from the board. | whole backend | [static] |
| R5 | No FEN/PGN in or out; move history exists only inside each `Chess()` instance. | — | [static] |

## 5. Synchronisation and divergence risks

The client keeps a **second, independent `Chess()` instance** (`Game/page.tsx:11`) and replays server echoes onto it. There is no FEN, sequence number or full-state message, so:

- If a client misses one message (reload, transient disconnect, a throw in the handler), its board is permanently wrong and cannot be corrected. [static]
- `chess.move(message.payload)` in the client handler is not in a try/catch (`Game/page.tsx:32`); if it throws, the board silently freezes. [static]
- A reloaded page gets a brand-new socket; the server has already deleted the game on `close` (`GameManager.ts:20-22`). [static]

## 6. Verified runtime defects (backend)

| # | Scenario | Observed result | Root cause |
|---|---|---|---|
| B1 | Any client sends the text `null` (valid JSON) | **Process crashes** (`TypeError: null is not an object (evaluating 'message.type')`), exit code 1; all games end | `GameManager.ts:44` |
| B2 | A player in a game sends `{"type":"move"}` with no payload | **Process crashes** (`undefined is not an object (evaluating 'message.payload.move')`) | `GameManager.ts:64` |
| B3 | One socket sends `init_game` twice (e.g. double-click "Play") | Socket is matched **against itself**, receives both colours, plays both sides | `GameManager.ts:48-54` (no `pendingUser !== socket` check; `Game/page.tsx:59-72` leaves the button enabled) |
| B4 | Illegal move or out-of-turn move | Nothing is sent back; the mover gets no feedback | `Game.ts:46-59` |
| B5 | Opponent closes the tab mid-game | Remaining player is told nothing; their further moves are silently ignored | `GameManager.ts:20-22` |
| B6 | Game ends, player queues again and is matched | New `init_game` arrives, but moves are routed to the **old finished game** (first match in `games.find`) and rejected; the player is stuck | `GameManager.ts:59-61`; finished games are never removed |
| B7 | Stalemate | Reported as a win (see R2) | `Game.ts:73-74` |

## 7. Frontend structure and quality

- **Routing:** two routes, `/` and `/Game` (capitalised path; unconventional). No not-found/error/loading UI files.
- **State:** local `useState` in the page; the `Chess` instance is mutated in place and `board` snapshots are copied out (`Game/page.tsx:11-13`). Acceptable at this size.
- **Board (`ChessBoard.tsx`):**
  - 64 `<div onClick>` cells of `w-8 h-8` (32 px) → a **256 px board** on every screen size.
  - Click-to-move only; no drag-and-drop; no selected-square highlight; no legal-move dots; no last-move or check highlight; clicking your own second piece sends an illegal move instead of reselecting.
  - **Board never flips for Black** — the `color` in `init_game` is ignored (`Game/page.tsx:24-27`).
  - Imports the `MOVE` constant from the page module (`ChessBoard.tsx:2`) — a component depending on a route file.
- **Socket hook:** throws inside `useEffect` if `NEXT_PUBLIC_WS_URL` is missing (`useSocket.ts:11-13`) → the page crashes rather than showing an error; the last two commits (`962d409`, `196a40e`) were both "fix env var error", suggesting this has bitten in deployment.
- **Styling:** `globals.css:25` forces `Arial` over the loaded Geist font; light/dark variables exist but the UI uses hard-coded `bg-blue-500` / `bg-green-*`; typo `gird-cols-1` in `page.tsx:12`; site metadata is still `"Create Next App"` (`layout.tsx:15-18`); headline "Play chess online on the #3 Site!".
- **Assets:** `chessboard.png` is **1.47 MB** for a decorative image; piece PNGs are raster (blurry when scaled up); 5 unused template SVGs.
- **Accessibility:** no keyboard interaction, no ARIA roles/labels on squares, piece `alt` text is codes like `wp`; colour-only square distinction.
- **Logging:** `console.log` on every click and message in production code (`ChessBoard.tsx:31,35`, `Game/page.tsx:22,30,36`; backend `GameManager.ts:57,63`).

## 8. Infrastructure and deployment

| Item | Finding |
|---|---|
| Env vars | Frontend: `NEXT_PUBLIC_WS_URL` (inlined at build time — must be set in the build environment, not just at runtime). Backend: `PORT`, `FRONTEND_ORIGIN`, `ALLOWED_ORIGINS`. Both packages provide `env.example`. |
| CORS | Reflects allowed origins on the HTTP server (`index.ts:28-30`); only `/health` exists, so this matters little. |
| WS origin check | Correct for browsers; non-browser clients bypass it (`index.ts:21`). Origin is not authentication. |
| Health check | `GET /health` → `{ok:true}`; does not reflect game load or readiness. |
| Lockfiles | Frontend has **both** `bun.lock` and `package-lock.json` → nondeterministic installs depending on tool. |
| Build | Backend has no build/typecheck script; `typescript` is only a peer dependency, so `tsc` is not available after `bun install`. |
| CI/CD, monitoring | None. Errors go to stdout only. |
| Production config | Not in the repo; it was **not possible to verify** the deployed setup. Typical PaaS hosts (Render, Railway, Fly, Heroku-like routers) close idle WebSockets after 55–100 s; with no heartbeat, a player who thinks for a minute may be disconnected and lose the game (B5). |
| Scaling | Single process, in-memory, global queue. Cannot run more than one instance without sticky sessions and shared state. |

## 9. Technical debt summary

1. No input validation or schema for the protocol → two remote crash bugs.
2. No game lifecycle (id, status, cleanup) → stuck players, self-matching, memory held until disconnect.
3. Duplicated protocol constants (`backend1/messages.ts` vs `frontend/src/app/Game/page.tsx:6-8`) with no shared types.
4. Duplicated game state on the client with no resync path.
5. Dead state: `users[]` (`GameManager.ts:8`), `startTime` (`Game.ts:9`), `moveCount` duplicates `chess.turn()`.
6. No tests at any level; no CI; two lockfiles.
7. Template leftovers: metadata, SVGs, README boilerplate.

## 10. What is genuinely good and should be kept

- Server-authoritative legality via `chess.js` — the right architecture for multiplayer chess.
- Small, readable codebase: easy to refactor without a rewrite.
- Origin allow-list and `/health` endpoint already exist.
- Modern, supported stack (Next 16, React 19, Tailwind 4, Bun).
- Both packages type-check cleanly under `strict`.
