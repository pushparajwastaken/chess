# Frontend

The chess website, built with Next.js and React. It needs the game server in `../backend1` to play a game. See the [root README](../README.md) for how to run both and how to deploy.

## Run

```bash
bun install
cp env.example .env
bun run dev
```

Open http://localhost:3000.

Use Bun only. `bun.lock` is the only lockfile.

## Environment

| Name | Meaning |
|---|---|
| `NEXT_PUBLIC_WS_URL` | Address of the game server, for example `ws://localhost:8080` |

Use a `wss://` address when the website uses HTTPS. Browsers block `ws://` there.

The value is built into the website, so rebuild after you change it.

## Checks

```bash
bun run typecheck
bun run lint
bun run test
bun run build
```

Typecheck and tests import types from `../backend1/protocol.ts`, so keep both folders checked out.

## Where things are

| Path | What it holds |
|---|---|
| `src/app/` | Pages: `/` (home), `/play`, the error page and the not-found page. `/Game` redirects to `/play` |
| `src/components/chess/` | Board, pieces and promotion picker |
| `src/components/game/` | Lobby, player panels, move list, controls and result |
| `src/components/ui/` | Shared buttons, dialogs and icons |
| `src/lib/` | Server messages, game state and the WebSocket connection |

Security headers are set in `next.config.ts`.

## Next.js version

`next` is pinned to 16.4.6 on purpose. Windows Application Control blocked the 16.5.2 compiler on a development PC, and 16.4.6 is outside the range of the known security advisories. Before upgrading, check that `bun run build` still works on Windows.
