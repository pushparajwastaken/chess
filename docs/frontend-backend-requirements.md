# Frontend and Backend Requirements

_First written 2026-12-12 with the Nocturne redesign. Updated 2026-12-17 for clocks and invite links._

This lists what the website needs from the game server. R1 to R9 are done, except rematch and public game pages, which are deferred. R10 is still open.

`backend1/protocol.ts` is the source of truth for messages. The frontend reads them in `frontend/src/lib/protocol.ts` and applies them in `frontend/src/lib/gameModel.ts`.

## Current contract

Client to server:

| Message | Used for |
|---|---|
| `{ type: "init_game" }` | Look for an opponent |
| `{ type: "cancel_seek" }` | Stop looking, or withdraw from an invite |
| `{ type: "create_invite" }` | Open a private game |
| `{ type: "join_invite", payload: { code } }` | Join a friend's private game |
| `{ type: "move", payload: { move: { from, to, promotion? } } }` | Make a move. `promotion` is `q`, `r`, `b` or `n` |
| `{ type: "resign" }` | Resign the game |
| `{ type: "offer_draw" }` | Offer a draw |
| `{ type: "accept_draw", payload: { ply } }` | Accept the opponent's offer. `ply` is the number of confirmed moves when the player answered |
| `{ type: "decline_draw", payload: { ply } }` | Decline the opponent's offer |
| `{ type: "resume", payload: { token } }` | Return to a game after a reload or a dropped connection |
| `{ type: "ping" }` | Check that the connection still works. Allowed at any time |

Server to client:

| Message | Used for |
|---|---|
| `{ type: "init_game", payload: { color, token } }` | Opponent found. `token` is private to this player and is used to resume |
| `{ type: "invite", payload: { code, token, host } }` | The player is waiting for the other side of an invite. `code` goes in the link, `token` is private |
| `{ type: "move", payload: { from, to, promotion? } }` | A move was accepted. Sent to both players |
| `{ type: "game_over", payload: { result, reason, winner? } }` | The game ended |
| `{ type: "state", payload: { color, moves, opponentConnected, drawOfferFrom } }` | The full game, sent after a resume |
| `{ type: "clock", payload: { white, black, running } }` | Milliseconds each player has left, and whose clock is running (`null` once the game is over) |
| `{ type: "opponent_status", payload: { connected, graceMs? } }` | The opponent dropped or came back |
| `{ type: "draw_offered", payload: { by } }` | A draw offer is open. Sent to both players; `by` is the color that offered |
| `{ type: "draw_declined" }` | The opponent declined your offer |
| `{ type: "pong" }` | Answer to `ping` |
| `{ type: "error", payload: { code, message } }` | A message was refused |

Values:

- `color` and `by` are `"white"` or `"black"`.
- `result` is `"white"`, `"black"` or `"draw"`.
- `reason` is `"checkmate"`, `"stalemate"`, `"threefold"`, `"insufficient"`, `"fifty_move"`, `"resign"`, `"agreement"`, `"abandon"` or `"timeout"`.
- `code` is `"bad_message"`, `"illegal_move"`, `"not_your_turn"`, `"no_game"`, `"already_seeking"`, `"already_playing"`, `"resume_failed"` or `"invite_not_found"`.

## Done

### R1: Reject illegal or out-of-turn moves
The server answers a refused move with `error` and the code `illegal_move`, `not_your_turn` or `no_game`. Only the sender gets it. The frontend takes the move back at once.

### R2: Correct draw results
`game_over` carries `result` and `reason`, so draws are reported as draws. A win also carries `winner`, which repeats `result` for older clients. A draw has no `winner`.

### R3: Opponent connection status
When a player drops, the opponent gets `opponent_status` with `connected: false` and `graceMs: 30000`. The player panel shows the countdown. If the player returns in time, the opponent gets `connected: true`. If not, the game ends with the reason `abandon` and the opponent wins.

### R4: Reconnection and resume
Each player gets a `token` in `init_game`. After a reload or a dropped connection, the frontend sends `resume` with it. The server answers with `state`, which holds every move so far.

A finished game can still be opened for 60 seconds. The server then answers with `state` followed by `game_over`, so a player who was away sees the final board and the result. This does not take up the connection, so a new game can start on it. After that, or if the game never existed, the server answers with the error `resume_failed`.

A connection can die without either side being told. The frontend sends `ping` every 15 seconds, and also when the page becomes visible or the device comes back online. If nothing at all arrives within 5 seconds, it treats the connection as dropped, reconnects and resumes.

If the same game is resumed in another tab, the old connection closes with code 4001 and does not reconnect by itself.

Games are kept in memory, so they cannot be resumed after a backend restart.

### R5: Finished games release the connection
The server frees both connections when a game ends, and keeps only the result for 60 seconds (R4). A new game uses the same connection.

### R6: Cancel search and no self-matching
`cancel_seek` leaves the queue and keeps the connection open. A second `init_game` gets the error `already_seeking`, or `already_playing` during a game, so a connection cannot be paired with itself.

### R7: Resign and draw offers
`resign` ends the game with the reason `resign`. `offer_draw` sends `draw_offered` to both players. The frontend shows an offer, including the player's own, only once this message arrives, so both screens match the server. If the opponent already has an open offer, `offer_draw` accepts it.

`accept_draw` ends the game with the reason `agreement`. `decline_draw` sends `draw_declined` to the player who offered. Any accepted move also cancels an open offer. The server ignores an answer whose `ply` is out of date, because it was meant for an offer that a move has already cancelled.

**Rematch is deferred.** There are no rematch messages. "New game" looks for the next available player instead.

### R8: Clocks
Every game is 10 minutes per player plus 5 seconds per move (`CLOCK_INITIAL_MS` and `CLOCK_INCREMENT_MS`). White's clock starts when the game does. A clock keeps running while its player is disconnected.

The server sends `clock` when the game starts, after every move, after `state`, and before `game_over`. It sends the time left rather than a timestamp, so a wrong clock on a player's device does not matter. The frontend only counts down for display.

When time runs out, the server ends the game with the reason `timeout`. The opponent wins, unless they have only a king left. Then it is a draw.

The frontend shows the time control from `TIME_CONTROL` in `frontend/src/lib/gameClock.ts`. A test fails if it differs from the server's.

### R9: Private games
`create_invite` answers with `invite`, whose `code` goes in the link `/play?invite=<code>`. The friend opens it and presses Join, which sends `join_invite`. Opening the link alone does not join, so a link preview cannot use it up.

The game starts when both players are connected. The one who arrived last plays White, because they are certain to be looking at the page. Each player's invite `token` becomes their game token. A player who drops while waiting sends `resume` as usual and gets back the invite, or the game if it has started.

If the host is away, the friend waits for them. A code works for one game. An invite with nobody connected is dropped after 30 minutes (`INVITE_IDLE_MS`). An unknown, used or expired code gets the error `invite_not_found`.

**Public game pages are deferred.** There is no public game ID, so a game cannot be watched or linked to. The resume token is private and must not be used in links.

## Open

### R10: Player identity
- **Now:** both players are "Anonymous".
- **Need:** optional display names in `init_game`, for example `opponent: { name }`.

## Frontend behaviour worth knowing

The old workarounds for draws, new games, cancelled searches and leaving a game are no longer needed. These two behaviours stay on purpose:

| Behaviour | File | Why it stays |
|---|---|---|
| A move that is not confirmed within 5 s is taken back, and the frontend reconnects to fetch the game. The move may still stand: if the server has it, it reappears | `frontend/src/lib/gameSession.ts` (`PENDING_TIMEOUT_MS`) | Fallback for a lost connection. Refused moves are taken back at once (R1) |
| Cancel ignores clicks within 600 ms of Play | `frontend/src/components/game/MatchmakingPanel.tsx` | Stops a double-click on Play from cancelling the search |
