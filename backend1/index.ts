import { WebSocketServer, type WebSocket } from "ws";
import { createServer } from "node:http";
import { handleConnection } from "./connection.ts";
import { intervalFromEnv } from "./env.ts";
import { GameManager } from "./GameManager.ts";
import { HEARTBEAT_MS } from "./protocol.ts";

const SHUTDOWN_TIMEOUT_MS = 5_000;
const CLOSE_GOING_AWAY = 1001;

const port = Number(process.env.PORT ?? 8080);
// Overridable so that tests do not have to wait for the real interval.
const heartbeatMs = intervalFromEnv(process.env.HEARTBEAT_MS, HEARTBEAT_MS);
const configuredOrigins = [
  process.env.FRONTEND_ORIGIN,
  process.env.ALLOWED_ORIGINS,
]
  .filter(Boolean)
  .flatMap((origin) => origin!.split(","))
  .map((origin) => origin.trim())
  .filter(Boolean);

const allowedOrigins =
  configuredOrigins.length > 0
    ? configuredOrigins
    : ["http://localhost:3000", "http://127.0.0.1:3000"];

const isOriginAllowed = (origin?: string) => {
  if (!origin) return true;
  return allowedOrigins.includes(origin);
};

const server = createServer((req, res) => {
  const origin = req.headers.origin;

  if (origin && isOriginAllowed(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
  }

  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  res.writeHead(404);
  res.end("Not found");
});

const wss = new WebSocketServer({
  server,
  verifyClient: ({ origin }, done) => {
    done(isOriginAllowed(origin), isOriginAllowed(origin) ? 200 : 403);
  },
});
const gameManager = new GameManager();

/** Sockets that have not answered the latest ping. */
const unanswered = new WeakSet<WebSocket>();

wss.on("connection", (ws) => {
  handleConnection(ws, gameManager);
  ws.on("pong", () => unanswered.delete(ws));
  // Without a listener an error event would end the process; close follows it.
  ws.on("error", () => {});
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (unanswered.has(ws)) {
      ws.terminate();
      continue;
    }
    unanswered.add(ws);
    if (ws.readyState === ws.OPEN) ws.ping();
  }
}, heartbeatMs);

// Games are held in memory, so they end with the process.
process.once("SIGTERM", () => {
  clearInterval(heartbeat);
  server.close(() => process.exit(0));
  for (const ws of wss.clients) ws.close(CLOSE_GOING_AWAY, "Server is restarting");
  // Grace-period timers and clients that never finish closing would otherwise keep the process up.
  setTimeout(() => process.exit(0), SHUTDOWN_TIMEOUT_MS);
});

server.listen(port, () => {
  console.log(`Server listening on port ${port}`);
  console.log(`Allowed origins: ${allowedOrigins.join(", ")}`);
});
