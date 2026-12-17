# Chess

Play chess online against another person. Press Play and you are paired with the next player looking for a game, or choose "Invite a friend" and send them the link. There are no accounts. Each player has 10 minutes, plus 5 seconds for every move.

The server checks every move, keeps the clocks and decides every result. You can resign, offer a draw, and return to your game after a reload or a dropped connection.

## Layout

| Folder | What it is |
|---|---|
| `backend1/` | WebSocket game server (Bun, chess.js) |
| `frontend/` | Website (Next.js, React) |
| `docs/` | Plans and the frontend/backend contract |

The message format is defined in `backend1/protocol.ts`.

## Run it locally

You need [Bun](https://bun.com) 1.4.2, the version CI uses. Bun is the only package manager here, so do not use npm, yarn or pnpm.

Start the backend:

```bash
cd backend1
bun install
cp env.example .env
bun run dev
```

Start the frontend in a second terminal:

```bash
cd frontend
bun install
cp env.example .env
bun run dev
```

Open http://localhost:3000 in two browser windows and press Play in both.

## Environment variables

| Where | Name | Meaning | Default |
|---|---|---|---|
| `backend1` | `PORT` | Port the server listens on | `8080` |
| `backend1` | `FRONTEND_ORIGIN` | Website address allowed to connect | `http://localhost:3000` and `http://127.0.0.1:3000` |
| `backend1` | `ALLOWED_ORIGINS` | More allowed addresses, separated by commas | none |
| `frontend` | `NEXT_PUBLIC_WS_URL` | Address of the backend, `ws://` or `wss://` | none, required |

`NEXT_PUBLIC_WS_URL` is built into the website. Rebuild the frontend after you change it.

## Checks

Run these in each folder:

| Check | `backend1` | `frontend` |
|---|---|---|
| Types | `bun run typecheck` | `bun run typecheck` |
| Lint | not set up | `bun run lint` |
| Tests | `bun run test` | `bun run test` |
| Build | not needed | `bun run build` |

GitHub Actions runs the same checks on every pull request and every push to `main`.

## Deploy

1. Deploy the backend first. The new frontend relies on messages that an older backend does not send.
2. Set `FRONTEND_ORIGIN` on the backend to the website's address.
3. Build the frontend with `NEXT_PUBLIC_WS_URL` set to the backend's address. Use `wss://` if the website uses HTTPS, because browsers block `ws://` there.
4. Deploy the frontend. Its host must install with `bun install`, because there is no npm lockfile.

`GET /health` on the backend returns `{ "ok": true }` when it is running.

## Limits

- **Games live in memory.** Restarting or redeploying the backend ends every game in progress.
- **Run one backend instance.** Two instances do not share players or games.
- **Disconnects:** a player has 30 seconds to come back. After that, their opponent wins. Their clock keeps running while they are away.
- **Invites:** a link works for one game. It stays open while the player who made it is on the page, and for 30 minutes after they disconnect.
- **Message size:** 4,096 bytes at most. The server closes the connection with code 1009 if a message is larger.
- **Message rate:** bursts of 20 messages, then 10 per second. The server closes the connection with code 1008 if a client goes over.
