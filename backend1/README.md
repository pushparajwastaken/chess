# Backend

The chess game server. It pairs players, checks every move and decides every result over a WebSocket connection. See the [root README](../README.md) for how to run it with the website and how to deploy.

## Run

```bash
bun install
cp env.example .env
bun run dev
```

`bun run dev` restarts when a file changes, which ends any games in progress. Use `bun run start` in production.

## Environment

| Name | Meaning | Default |
|---|---|---|
| `PORT` | Port to listen on | `8080` |
| `FRONTEND_ORIGIN` | Website address allowed to connect | `http://localhost:3000` and `http://127.0.0.1:3000` |
| `ALLOWED_ORIGINS` | More allowed addresses, separated by commas | none |

For production, set `FRONTEND_ORIGIN` to the website's address:

```bash
FRONTEND_ORIGIN=https://chess.example.com
```

The defaults apply only when neither origin variable is set.

## Checks

```bash
bun run typecheck
bun run test
```

## Messages

`protocol.ts` defines every message and limit. The frontend imports its types, so keep that file free of runtime imports.

`GET /health` returns `{ "ok": true }` for health checks.

## Limits

| Limit | Value | What happens |
|---|---|---|
| Message size | 4,096 bytes | The connection closes with code 1009 |
| Message rate | Bursts of 20, then 10 per second | The connection closes with code 1008 |
| Time to return after a disconnect | 30 seconds | The opponent wins |
| Thinking time | 10 minutes each, plus 5 seconds per move | The opponent wins, or it is a draw if they have only a king |
| Invite with nobody connected | 30 minutes, and at most 10,000 of them | The invite is dropped, oldest first |
| Connection check | Every 25 seconds | A connection that did not answer the last check is closed |

If a player resumes a game on a new connection, the old one closes with code 4001.

## Restarts

Games are kept in memory. Stopping, restarting or redeploying the server ends every game in progress. Run one instance only, because instances do not share players or games.
