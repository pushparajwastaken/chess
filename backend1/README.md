# backend1

To install dependencies:

```bash
bun install
```

Create your env file:

```bash
cp env.example .env
```

To run:

```bash
bun run start
```

## Environment

```bash
PORT=8080
FRONTEND_ORIGIN=http://localhost:3000
```

For production, set `FRONTEND_ORIGIN` to your deployed frontend URL, for example:

```bash
FRONTEND_ORIGIN=https://your-app.vercel.app
```

If you have more than one frontend origin, use:

```bash
ALLOWED_ORIGINS=https://your-app.vercel.app,https://www.your-domain.com
```

The server also exposes `GET /health` for deployment health checks.

This project was created using `bun init` in bun v1.3.14. [Bun](https://bun.com) is a fast all-in-one JavaScript runtime.
