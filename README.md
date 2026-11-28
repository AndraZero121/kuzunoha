# Kuzunoha

**Self-Hosted Real-Time Uptime & Log Telemetry Dashboard**

Kuzunoha is a lightweight, self-hosted telemetry service built with **Rust** (`axum`, `tokio`, `sqlx`, `rustls`) and an embedded **React + Vite + Tailwind CSS** frontend (`rust-embed`). It provides authenticated log ingestion with batched SQLite persistence, periodic HTTP uptime and SSL/TLS certificate expiration monitoring, and real-time Server-Sent Events (SSE) streaming — packaged into a single deployable binary.

---

## Features

- **Authenticated Log Ingestion (`POST /api/v1/ingest`)**
  - Constant-time `x-api-key` header verification executed before body deserialization.
  - Payload validation (`service`, `level`, `message` non-empty; `level` normalized to uppercase; optional structured JSON `metadata`).
  - Non-blocking `mpsc` queue (`10,000` capacity) decouples ingestion latency from disk writes.
- **Batched SQLite Persistence**
  - Background `log_writer` flushes logs in multi-row batches of up to `100` records or every `500 ms`.
  - Automatically drains and flushes any remaining buffered logs on `Ctrl+C` / `SIGTERM`.
- **HTTP Uptime & SSL/TLS Certificate Monitoring**
  - Background `uptime_poller` checks active targets from SQLite every `30` seconds with bounded concurrency (`16` concurrent checks) and a `10 s` HTTP request timeout.
  - Inspects leaf X.509 certificate expiration (`not_after`) for `https://` targets (and `http://` targets that redirect to `https://`), including domain, IPv4, and IPv6 hosts.
  - Continues computing negative `ssl_days_remaining` even when a certificate is already expired or not yet valid, logging warnings when remaining validity is `<= 14` days.
- **Real-Time Telemetry Streaming (`GET /api/v1/stream`)**
  - Broadcasts live `Log` and `Uptime` events over Server-Sent Events (`text/event-stream`) with `15 s` keep-alive heartbeats and clean stream termination on server shutdown.
- **Embedded Single-Binary Frontend**
  - Serves `frontend/dist` directly via `rust-embed` with MIME detection, SPA route fallback (`index.html`), and proper `404` responses for unknown `/api/*` or `/assets/*` paths.
- **Hardened SQLite Storage**
  - Configures `foreign_keys = ON`, `busy_timeout = 5s`, `WAL` journal mode, `NORMAL` synchronous mode (for file-backed databases), and indexed tables.

---

## Architecture

```text
                    x-api-key + JSON
  Client / App ────────────────────────► POST /api/v1/ingest
                                                │
                      ┌─────────────────────────┴─────────────────────────┐
                      ▼                                                   ▼
          mpsc queue (10,000)                               broadcast channel (1,024)
                      │                                                   ▲
                      ▼                                                   │
           workers::log_writer                                            │
       (batch <= 100 or every 500ms)                                      │
                      │                                                   │
                      ▼                                                   │
        SQLite (logs, monitors, uptime_checks)                            │
                      ▲                                                   │
                      │                                                   │
           workers::uptime_poller ────────────────────────────────────────┘
         (every 30s, max 16 concurrent,                             TelemetryEvent
           HTTP + X.509 SSL expiry)                                       │
                                                                          ▼
  Dashboard / Browser ◄─────── GET /api/v1/stream (SSE) ◄─────────────────┘
         │
         └────────────────────► GET /* (rust-embed frontend/dist)
```

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Backend** | Rust (Edition 2024), Axum `0.8`, Tokio `1`, Tower/Hyper (via Axum), SQLx `0.9` (SQLite) |
| **HTTP & TLS** | Reqwest `0.13` (`rustls`), Rustls `0.23` (`ring`), `tokio-rustls`, `webpki-roots`, `x509-parser` |
| **Static Assets** | `rust-embed`, `mime_guess` |
| **Observability & Config** | `tracing`, `tracing-subscriber`, `dotenvy`, `chrono`, `serde` |
| **Frontend** | React `19`, TanStack Router, Tailwind CSS `4`, Vite `8`, TypeScript, Biome |

> **Current Project Scope:** The Rust telemetry backend (ingestion, batched writer, uptime/SSL poller, SSE streaming, SQLite persistence, and static asset serving) is implemented and tested. The `frontend/` workspace currently contains the starter TanStack Router + Tailwind template (`frontend/dist` is prebuilt), and monitor targets are managed directly via the SQLite `monitors` table.

---

## Prerequisites

- **Rust toolchain** supporting Edition 2024 (`rustc >= 1.85`; verified with `rustc 1.96.0`)
- **Bun** (or Node.js) if you want to develop or rebuild the `frontend/` bundle
- **SQLite CLI (`sqlite3`)** *(optional, useful for inspecting or managing `monitors` directly)*

---

## Configuration

Kuzunoha reads environment variables from the process environment and `.env` (via `dotenvy`).

| Variable | Default | Description |
| --- | --- | --- |
| `BIND_ADDR` | `0.0.0.0:8080` | TCP host and port the HTTP server binds to. |
| `DATABASE_URL` | `sqlite:telemetry.db?mode=rwc` | SQLite connection string passed to `sqlx`. |
| `INGEST_API_KEY` | `dev-secret-key` | Shared secret required in the `x-api-key` header for `POST /api/v1/ingest`. Always set a strong random key outside local development. |

Copy `.env.example` to `.env` if you are setting up a fresh clone:

```bash
cp .env.example .env
```

---

## Getting Started

### 1. Build the Frontend Assets

In **debug** mode (`cargo run`), `rust-embed` reads files dynamically from `frontend/dist` on disk. In **release** mode (`cargo build --release`), `rust-embed` embeds `frontend/dist` directly into the binary at compile time, so build the frontend before compiling a release binary:

```bash
cd frontend
bun install
bun run build
cd ..
```

### 2. Run the Server

Development mode:

```bash
cargo run
```

Release mode:

```bash
cargo build --release
./target/release/kuzunoha
```

Once running, the server listens on `http://0.0.0.0:8080` (or your configured `BIND_ADDR`).

### 3. Run with Docker & Docker Compose

Ensure `.env` exists with your `INGEST_API_KEY` (Compose automatically reads `.env` for variable substitution and persists the SQLite database in the named volume `kuzunoha_data` mounted at `/data`):

```bash
docker compose up -d --build
```

Check container status and logs:

```bash
docker compose ps
docker compose logs -f kuzunoha
```

You can override the host port by setting `KUZUNOHA_PORT` in `.env` or your shell (defaults to `8080`):

```bash
KUZUNOHA_PORT=9090 docker compose up -d
```

To build and run with `docker` directly:

```bash
docker build -t kuzunoha:latest .
docker run -d \
  --name kuzunoha \
  -p 8080:8080 \
  -e INGEST_API_KEY="your-strong-secret-key" \
  -v kuzunoha_data:/data \
  kuzunoha:latest
```

---

## API Reference

### `POST /api/v1/ingest`

Ingests a structured application log entry, queues it for batched SQLite insertion, and broadcasts it to active SSE subscribers.

- **Authentication:** `x-api-key: <INGEST_API_KEY>` header required.
- **Request Body (`application/json`):**

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `service` | `string` | Yes | Trimmed; must not be blank. |
| `level` | `string` | Yes | Trimmed and normalized to uppercase (e.g. `INFO`, `WARN`, `ERROR`); must not be blank. |
| `message` | `string` | Yes | Must contain non-whitespace characters. |
| `metadata` | `JSON value` | No | Any valid JSON value; stored as serialized JSON text in SQLite. |

- **Example Request:**

```bash
curl -i -X POST http://127.0.0.1:8080/api/v1/ingest \
  -H "Content-Type: application/json" \
  -H "x-api-key: your-api-key" \
  -d '{
    "service": "auth-api",
    "level": "warn",
    "message": "Slow token verification detected",
    "metadata": { "latency_ms": 420, "region": "ap-southeast-1" }
  }'
```

- **Responses:**
  - `202 Accepted` — Log validated, queued for persistence, and broadcast to SSE.
  - `400 Bad Request` — `service`, `level`, or `message` is empty/whitespace.
  - `401 Unauthorized` — Missing, empty, or invalid `x-api-key`.
  - `422 Unprocessable Entity` / `400 Bad Request` — Invalid JSON payload or missing `Content-Type: application/json`.
  - `500 Internal Server Error` — Internal log writer channel is unavailable.

---

### `GET /api/v1/stream`

Opens a real-time Server-Sent Events (`text/event-stream`) connection emitting `TelemetryEvent` JSON payloads (with `15 s` `keep-alive` comments).

- **Example (`curl`):**

```bash
curl -N http://127.0.0.1:8080/api/v1/stream
```

- **Example (`Browser EventSource`):**

```ts
const source = new EventSource('/api/v1/stream')
source.onmessage = (event) => {
  const telemetry = JSON.parse(event.data)
  console.log(telemetry.type, telemetry.payload)
}
```

- **Event Payloads:**

Log event (`type: "Log"`):

```json
{
  "type": "Log",
  "payload": {
    "service": "auth-api",
    "level": "WARN",
    "message": "Slow token verification detected",
    "metadata": "{\"latency_ms\":420,\"region\":\"ap-southeast-1\"}",
    "timestamp": "2026-11-28T07:00:00.123456Z"
  }
}
```

Uptime event (`type: "Uptime"`):

```json
{
  "type": "Uptime",
  "payload": {
    "monitor_id": 1,
    "name": "Rust Lang Official",
    "target": "https://www.rust-lang.org",
    "is_up": true,
    "status": 200,
    "latency_ms": 142,
    "ssl_days_remaining": 64,
    "error": null,
    "checked_at": "2026-11-28T07:00:30.456789Z"
  }
}
```

---

## Database Schema (SQLite)

Tables and indexes are created automatically on startup (`init_db` in `src/main.rs`):

- **`logs`**: `id`, `service`, `level`, `message`, `metadata`, `created_at` (RFC3339 UTC)
  - Indexes: `idx_logs_created_at(created_at)`, `idx_logs_service_level(service, level)`
- **`monitors`**: `id`, `name`, `url` (`UNIQUE`), `active` (`1` = enabled, `0` = paused)
  - When `monitors` is completely empty on startup, Kuzunoha seeds `"Rust Lang Official"` (`https://www.rust-lang.org`).
- **`uptime_checks`**: `id`, `monitor_id` (`FOREIGN KEY -> monitors(id) ON DELETE CASCADE`), `is_up`, `status_code`, `latency_ms`, `ssl_days_remaining`, `error_message`, `checked_at` (RFC3339 UTC)
  - Index: `idx_uptime_checks_monitor_checked(monitor_id, checked_at)`

### Managing Monitor Targets

You can add, pause, or delete monitored URLs directly in SQLite:

```bash
# Add a new HTTPS monitor
sqlite3 telemetry.db \
  "INSERT INTO monitors (name, url, active) VALUES ('My Service', 'https://example.com/health', 1);"

# Pause a monitor
sqlite3 telemetry.db \
  "UPDATE monitors SET active = 0 WHERE url = 'https://www.rust-lang.org';"

# Delete a monitor (cascades to uptime_checks)
sqlite3 telemetry.db \
  "DELETE FROM monitors WHERE id = 1;"
```

---

## Development & Testing

### Backend Checks

```bash
# Format check
cargo fmt --check

# Lint with strict warnings
cargo clippy --all-targets -- -D warnings

# Run unit & integration tests
cargo test
```

### Frontend Checks

```bash
cd frontend
bun run dev     # Vite dev server on port 3000
bun run check   # Biome format + lint check
bun run build   # Production bundle to frontend/dist
```

---

## CI/CD & Releases

Kuzunoha includes GitHub Actions workflows under `.github/workflows/`:

- **CI (`.github/workflows/ci.yml`)**: Runs on every push and pull request to `main`/`master` — type-checks and builds `frontend/`, verifies Rust formatting (`cargo fmt --check`), lints (`cargo clippy --all-targets -- -D warnings`), runs tests (`cargo test --locked`), builds the release binary, and verifies the `Dockerfile` build.
- **Release (`.github/workflows/release.yml`)**: Triggers on version tags matching `v*` (e.g., `v0.1.0`):
  - Builds and tests the Linux `x86_64` release binary with embedded `frontend/dist`.
  - Publishes a GitHub Release with auto-generated release notes, `.tar.gz` archive, and `.sha256` checksum.
  - Builds and pushes versioned container images (`0.1.0`, `0.1`, `latest`) to `ghcr.io/<owner>/kuzunoha`.

To cut a new release version:

```bash
git tag v0.1.0
git push origin v0.1.0
```

---

## Project Structure

```text
.
├── .github/
│   └── workflows/
│       ├── ci.yml                 # Frontend, Rust & Docker CI pipeline
│       └── release.yml            # Binary archive, GHCR image & GitHub Release workflow
├── Cargo.toml
├── Cargo.lock
├── Dockerfile                     # Multi-stage production container build
├── docker-compose.yml             # Local/self-hosted Compose deployment with /data volume
├── .dockerignore
├── .env.example
├── .gitignore
├── README.md
├── src/
│   ├── main.rs                    # Entrypoint, DB initialization, router & graceful shutdown
│   ├── models.rs                  # Shared payloads, DB models & TelemetryEvent enum
│   ├── state.rs                   # AppState (DB pool, API key, channels, shutdown signal)
│   ├── handlers/
│   │   ├── mod.rs
│   │   ├── assets.rs              # Embedded frontend static handler & SPA fallback
│   │   ├── ingest.rs              # ApiKeyAuth extractor & POST /api/v1/ingest
│   │   └── stream.rs              # GET /api/v1/stream SSE broadcaster
│   └── workers/
│       ├── mod.rs
│       ├── log_writer.rs          # Batched SQLite log writer with shutdown flush
│       └── uptime_poller.rs       # Concurrent HTTP uptime & X.509 SSL expiry poller
└── frontend/
    ├── package.json
    ├── vite.config.ts
    ├── src/                       # React + TanStack Router application
    └── dist/                      # Built static assets embedded via rust-embed
```

---

## Security Notes

- Never commit `.env` or local `telemetry.db*` files to version control.
- Always change `INGEST_API_KEY` from any example or default value before exposing Kuzunoha beyond localhost.
- Place Kuzunoha behind a TLS-terminating reverse proxy (such as Caddy or Nginx) when deploying on a public network.
