# 02 — Product Gap Analysis

Evidence for every "current state" claim is in [01-repository-analysis.md](01-repository-analysis.md). `[verified]` = reproduced at runtime against a scratch copy.

## 1. Current feature inventory

### Already implemented and working
| Feature | Evidence |
|---|---|
| Anonymous "Play" → paired with the next waiting player | `GameManager.ts:44-55` |
| Colour assignment (first in queue = White) | `Game.ts:18-34` |
| Server-side legal-move validation incl. castling, en passant, check/checkmate | `Game.ts:54-59` via chess.js |
| Turn enforcement | `Game.ts:46-52` [verified: out-of-turn move ignored] |
| Real-time move broadcast to both players | `Game.ts:64-70` [verified] |
| Checkmate detection → `game_over` with correct winner | `Game.ts:73-85` [verified: Fool's Mate → `winner: black`] |
| Origin allow-list, `/health` endpoint | `index.ts` |

### Implemented but incomplete
| Feature | Gap |
|---|---|
| Click-to-move | No selection highlight, no reselect, no legal-move hints, no illegal-move feedback |
| Game over | Server sends it; client only `console.log`s (`Game/page.tsx:35-37`) |
| Matchmaking | Single global queue; no "searching…" state; no cancel; self-match possible [verified] |
| Error handling | Only unparsable JSON gets an error; malformed but parsable messages **crash the server** [verified] |
| Disconnect handling | Game deleted server-side; opponent never told [verified] |
| Dark mode | CSS variables exist (`globals.css:15-20`) but components hard-code colours |

### Present in UI / protocol but not functional
| Item | Why |
|---|---|
| Pawn promotion | Client never sends `promotion` → move rejected [verified] |
| Playing as Black | Board is not flipped; Black plays upside-down |
| Second game in the same tab | Moves routed to old finished game [verified] |
| Draws | Reported as a win for one side [verified] |

### Completely missing
Clocks / time controls · move list · captured pieces · last-move & check highlight · drag-and-drop · move animation · sound · resign · draw offer · abort · rematch · game-over screen · opponent identity / connection status · reconnection · private games / invite links · accounts / guest identity · profiles · ratings · history · persistence (no DB) · settings / themes · FEN/PGN · analysis / engine · puzzles · play vs computer · mobile layout · keyboard/a11y · tests · CI · monitoring.

### Technically implemented but needing improvement
- Duplicated client game state without resync (`Game/page.tsx:11`).
- Duplicated protocol constants (frontend page vs `backend1/messages.ts`).
- Raster piece images; 1.47 MB landing image.
- Global `console.log` noise on both sides.

## 2. UX problems (ranked by player impact)

1. **Games cannot be finished reliably**: promotion impossible, draws shown as wins (once the UI shows results), opponent disappearance is silent, a network blip loses the game.
2. **Black plays upside down.**
3. **No feedback loop**: an illegal click silently drops your selection; after "Play" nothing tells you you're in a queue; at game end nothing happens.
4. **Tiny board** (256 px fixed) — unusable on desktop, awkward on mobile.
5. **No game context**: no opponent, no clock, no move list, no whose-turn indicator.
6. **Brand/identity**: template metadata, "#3 Site" copy, mismatched fonts, stock blue button, decorative 1.5 MB image.

## 3. Competitive comparison

Benchmarked from the publicly visible play experience and documentation of Chess.com and Lichess (general product knowledge; no screenshots or assets used). The goal is to learn patterns, not to copy layouts.

| Capability | Chess.com | Lichess | This project | Expectation level |
|---|---|---|---|---|
| Responsive board, drag + click | ✔ | ✔ | click only, 256 px | **Essential** |
| Legal-move dots, last-move, check highlight | ✔ | ✔ | ✘ | **Essential** |
| Promotion picker | ✔ | ✔ | ✘ (broken) | **Essential** |
| Clocks with time controls | ✔ | ✔ | ✘ | **Essential** for online play |
| Move list (SAN), navigate back through moves | ✔ | ✔ | ✘ | **Essential** |
| Resign / draw offer / abort / rematch | ✔ | ✔ | ✘ | **Essential** |
| Reconnect to a running game | ✔ | ✔ (game URL is the state) | ✘ | **Essential** |
| Opponent disconnect countdown / claim win | ✔ | ✔ | ✘ | **Essential** |
| Private game via link | ✔ | ✔ | ✘ | High |
| Guest play without sign-up | limited | ✔ (anonymous) | ✔ (only mode) | High — keep this |
| Accounts, ratings, history | ✔ | ✔ | ✘ | High (after core) |
| Sounds, premoves, board/piece themes | ✔ | ✔ | ✘ | Medium |
| Post-game engine analysis | ✔ (paid depth) | ✔ free, client-side Stockfish WASM | ✘ | Medium |
| PGN/FEN export & import | ✔ | ✔ | ✘ | Medium (cheap with chess.js) |
| Puzzles, openings explorer, lessons | ✔ | ✔ | ✘ | Low for now |
| Social, clubs, tournaments, streaming | ✔ | ✔ | ✘ | Out of scope |

### Patterns worth learning
- **Lichess: the game URL _is_ the game.** Reloading or sharing `/game/<id>` restores state. This one decision solves reconnection, spectating and invite links together.
- **Lichess: zero-friction start.** "Play" works without an account; identity is added later.
- **Both: clocks are server-authoritative**, and the client only interpolates between server timestamps.
- **Both: disconnect grace period** with a visible countdown and a "claim victory" option.
- **Chess.com: game-over modal** that summarises the result, then offers Rematch / New game / Analyse as the next action. This drives retention.
- **Both: move list doubles as navigation.** Clicking a past move previews that position without affecting the live game.

### Differentiation opportunities (realistic for a small team)
1. **Calm, focused game room**: one distinctive visual identity (see 03) with no ads or clutter, fast to load. That is easy to beat Chess.com on.
2. **Instant private-room flow**: "Create game → copy link → friend joins" in under 5 seconds, no account. Strong for playing with friends.
3. **Built-in, free post-game review** using client-side Stockfish WASM (Lichess does this, Chess.com paywalls depth). Ship it after the core is solid.
4. **Honest, legible game-state UI**: clear connection indicator, explicit "opponent reconnecting 0:27" states. Reliability as a visible feature.

## 4. Prioritised opportunities

Priority uses product value × (1/effort), constrained by dependencies.

| Rank | Opportunity | Value | Effort | Depends on |
|---|---|---|---|---|
| 1 | Make the server crash-proof (validate every message) | Critical | Low | — |
| 2 | Game lifecycle: ids, status, cleanup, no self-match, correct results (incl. draws) | Critical | Medium | 1 |
| 3 | Promotion (protocol + picker) and board orientation for Black | Critical | Low | — |
| 4 | Full-state sync (FEN + move list + seq) and reconnection with grace period | Critical | Medium | 2 |
| 5 | Heartbeat (ping/pong) to survive proxy idle timeouts | High | Low | — |
| 6 | Resign / draw offer / abort / rematch / game-over screen | High | Medium | 2 |
| 7 | Server-authoritative clocks (3 presets) | High | Medium | 2, 4 |
| 8 | Responsive board with drag + click, highlights, animation, sound | High | Medium | 3 |
| 9 | Design system + redesigned landing / lobby / game screen | High | Medium | (parallel to 4–8) |
| 10 | Private game via link | High | Low–Med | 2, 4 |
| 11 | Guest identity (display name stored locally, signed token) | Medium | Low | 4 |
| 12 | Persistence (finished games → DB), PGN export, history | Medium | Medium | 2, 11 |
| 13 | Accounts, ratings (Glicko-2), profiles, stats | Medium | High | 12 |
| 14 | Post-game analysis with Stockfish WASM | Medium | Medium | 12 (or local PGN) |
| 15 | Play vs computer | Medium | Low–Med | Stockfish WASM |
| 16 | Puzzles, opening explorer, variants, tournaments | Low (now) | High | accounts, data |

**Explicitly not now:** puzzles, opening explorer, tournaments, chat (moderation cost), variants, social features, mobile apps. See [06-executive-summary.md](06-executive-summary.md).
