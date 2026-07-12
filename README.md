# Hörheft

A field notebook for words heard in Schwäbisch Gmünd. React frontend, Express + SQLite backend, Claude API for decoding overheard German and mining vocabulary from WhatsApp exports.

## Architecture

- **`client/`** — Vite + React frontend (the original single-file artifact, split into components).
- **`server/`** — Express API. All Anthropic API calls happen here, so the API key never reaches the browser. Cards and spaced-repetition state are persisted in SQLite (`better-sqlite3`).
- SQLite file lives at `DATA_DIR/hoerheft.db` (default `./data`, override via env var — see below).

## Local development

```bash
npm install
npm run install:client
cp .env.example .env   # then fill in ANTHROPIC_API_KEY

npm run dev:server      # http://localhost:3000 — API + serves nothing else yet
npm run dev:client      # http://localhost:5173 — Vite dev server, proxies /api to :3000
```

Open `http://localhost:5173` during development. Vite's dev proxy forwards `/api/*` to the Express server (configurable via `VITE_API_PROXY_TARGET`).

## Production build

```bash
npm run build    # builds client/dist
npm start        # serves the built frontend + API from one process on $PORT
```

## Deploying on Hetzner

The simplest path is a small CPX/CX instance running Docker.

1. **Provision a server** (Hetzner Cloud console or `hcloud`), Ubuntu/Debian image, with Docker + Docker Compose installed.
2. **Copy the repo** to the server (`git clone`, or `rsync`/`scp`).
3. **Create `.env`** on the server from `.env.example` with your real `ANTHROPIC_API_KEY`.
4. **Start it:**

   ```bash
   docker compose up -d --build
   ```

   This builds the image, runs the app on port 3000, and persists SQLite data in the named volume `hoerheft-data` (mounted at `/data` inside the container) — so `docker compose down && docker compose up -d` (or a redeploy) doesn't lose the notebook.

5. **Put a reverse proxy in front** for TLS — e.g. [Caddy](https://caddyserver.com/) is the least fuss on a small Hetzner box:

   ```caddyfile
   hoerheft.example.com {
       reverse_proxy localhost:3000
   }
   ```

   Caddy auto-provisions and renews Let's Encrypt certs. (Nginx + certbot works too if you already run that stack.)

6. **Back up `/data`** periodically (it's just one SQLite file) — e.g. a cron job that copies the Docker volume or runs `sqlite3 .backup` off-box.

### Without Docker

If you'd rather run it directly with a process manager:

```bash
npm ci
npm run build
npm ci --omit=dev --prefix client   # not required if you already built above
DATA_DIR=/var/lib/hoerheft ANTHROPIC_API_KEY=... PORT=3000 node server/index.js
```

Wrap that in a systemd unit (or `pm2`) so it restarts on crash/reboot, and again put Caddy/Nginx in front for TLS. `better-sqlite3` ships prebuilt binaries for common platforms; if `npm install` tries to compile from source, install `build-essential` and `python3` first.

## Environment variables

| Variable | Required | Default | Notes |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | yes | — | Server-side only. |
| `ANTHROPIC_MODEL` | no | `claude-opus-4-8` | Any current Claude model ID. |
| `PORT` | no | `3000` | |
| `DATA_DIR` | no | `./data` | Directory holding `hoerheft.db`. Point this at a persistent volume in production. |

## API

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/cards` | List all notebook cards |
| `POST` | `/api/cards` | Add card(s) — `{ cards: [...] }`, dedups by German headword |
| `PATCH` | `/api/cards/:id/rate` | Apply a review rating (`again`/`hard`/`good`/`easy`), returns updated card with new due date |
| `DELETE` | `/api/cards/:id` | Remove a card |
| `POST` | `/api/claude/decode` | `{ phonetic, context }` → candidate German words heard |
| `POST` | `/api/claude/analyze-chat` | `{ chatText }` → chat summary + extracted vocabulary |
