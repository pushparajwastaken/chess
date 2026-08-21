import { WebSocketServer } from "ws";
import { createServer } from "node:http";
import { GameManager } from "./GameManager.ts";

const port = Number(process.env.PORT ?? 8080);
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

wss.on("connection", function connection(ws) {
  gameManager.addUser(ws);
  ws.on("close", () => {
    gameManager.removeUser(ws);
  });
});

server.listen(port, () => {
  console.log(`Server listening on port ${port}`);
  console.log(`Allowed origins: ${allowedOrigins.join(", ")}`);
});
