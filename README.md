<p align="center">
  <img src="frontend/public/kuzunoha.webp" alt="Kuzunoha logo" width="140" height="140" style="border-radius: 16px;" />
</p>

<h1 align="center">Kuzunoha</h1>

<p align="center">
  <strong>Self-Hosted Real-Time Uptime &amp; Log Telemetry Dashboard</strong>
</p>

<p align="center">
  <a href="https://github.com/AndraZero121/kuzunoha/actions/workflows/ci.yml"><img src="https://github.com/AndraZero121/kuzunoha/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/AndraZero121/kuzunoha/actions/workflows/release.yml"><img src="https://github.com/AndraZero121/kuzunoha/actions/workflows/release.yml/badge.svg" alt="Release" /></a>
</p>

Kuzunoha is a fast, lightweight, single-binary telemetry platform built with **Rust** (`axum`, `tokio`, `sqlx`, `rustls`) and an embedded **React + TanStack Router + Motion + Toastr** web console (`rust-embed`). It combines authenticated log ingestion, batched SQLite persistence, concurrent HTTP/SSL uptime monitoring, and live Server-Sent Events (SSE) streaming into one self-hosted deployment.

---

## ✨ Key Highlights

- 🚀 **Single-Binary Deployment** — Frontend assets (`frontend/dist`) are embedded directly into the Rust binary via `rust-embed`.
- 📥 **High-Throughput Log Ingestion** — `POST /api/v1/ingest` validates payloads, verifies `x-api-key` in constant time before body parsing, queues entries through a `10,000`-slot `mpsc` channel, and flushes in batches (`100` rows or `500 ms`) with full flush-on-shutdown.
- 🌐 **Concurrent Uptime & SSL Monitoring** — Background poller checks active targets every `30 s` (`MAX_CONCURRENT_CHECKS = 16`, `10 s` HTTP timeout) and inspects X.509 leaf certificates (domain, IPv4, IPv6, HTTP→HTTPS redirects, and negative days for already-expired certificates).
- 📡 **Live SSE Telemetry Stream** — `GET /api/v1/stream` broadcasts real-time `Log` and `Uptime` events with `15 s` keep-alives and clean shutdown termination.
- 🎨 **Interactive Telemetry Dashboard** — Responsive across mobile, tablet, and desktop with a collapsible sidebar + mobile drawer built on **Shadcn UI** (`radix-ui`), **Recharts** real-time latency & log throughput charts, **Motion (`motion/react`)**, **Toastr** live alerts, and **System / Light / Dark** themes. See [`frontend/README.md`](frontend/README.md).
- 💾 **Zero-Dependency Embedded SQLite** — Runs with `foreign_keys = ON`, `WAL` journal mode, `synchronous = NORMAL`, `busy_timeout = 5s`, and indexed queries.

---

## 🏗️ Architecture

```text
                    x-api-key + JSON
  Apps / Services ─────────────────────► POST /api/v1/ingest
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
        SQLite (logs, monitors, uptime_checks) ◄───► REST API (/api/v1/*) │
                      ▲                                                   │
                      │                                                   │
           workers::uptime_poller ────────────────────────────────────────┘
         (every 30s, max 16 concurrent,                             TelemetryEvent
           HTTP + X.509 SSL expiry)                                       │
                                                                          ▼
  Web Dashboard ◄────────────── GET /api/v1/stream (SSE) ─────────────────┘
        │
        └──────────────────────► GET /* (rust-embed frontend/dist)
```

---

## 🧰 Tech Stack

| Component | Stack |
| :--- | :--- |
| 🦀 **Backend** | Rust (Edition 2024), `axum 0.8`, `tokio 1`, `sqlx 0.9` (SQLite), `reqwest 0.13`, `rustls 0.23` (`ring`), `tokio-rustls`, `x509-parser`, `rust-embed` |
| ⚛️ **Frontend** | React `19`, TanStack Router, Shadcn UI (`radix-ui`), Recharts `3`, Tailwind CSS `4`, `motion` (`motion/react`), `toastr`, `lucide-react`, Vite `8`, Biome |
| 🐳 **Containers & CI** | Multi-stage `Dockerfile`, `docker-compose.yml`, GitHub Actions (`ci.yml` & `release.yml` with GHCR + `.tar.gz` releases) |

---

## ⚙️ Configuration

Kuzunoha reads configuration from environment variables or a `.env` file in the project root (`dotenvy`).

| Variable | Default | Description |
| :--- | :--- | :--- |
| `BIND_ADDR` | `0.0.0.0:8080` | TCP address and port for the HTTP server |
| `DATABASE_URL` | `sqlite:telemetry.db?mode=rwc` | SQLite connection string passed to `sqlx` |
| `INGEST_API_KEY` | `dev-secret-key` | Shared secret required in `x-api-key` for ingest, mutations, alerts & digests |
| `DASHBOARD_SYNC_ENV_KEY` | `true` | Auto-connects built-in dashboard UI to `.env` `INGEST_API_KEY` (`false` for read-only public deployments) |
| `KUZUNOHA_PORT` | `8080` | Host port mapping used by `docker-compose.yml` |
| `RETENTION_DAYS` | `30` | Auto-prune logs/checks older than N days (`0` disables; keeps open tickets) |
| `DISCORD_WEBHOOK_URL` | *(optional)* | Default Discord webhook URL (can also be managed in `/notifications`) |
| `AI_PROVIDER` / `AI_API_KEY` | `fallback` | AI digest provider (`fallback`, `openai`, `gemini`, `anthropic`), model & base URL |
| `SMTP_*` / `MAILER_TO` | *(optional)* | Optional SMTP relay credentials & schedule (`MAILER_SCHEDULE_HOURS`) |

```bash
# Auto-generate a 256-bit INGEST_API_KEY and create/update `.env`
cargo run -- keygen --write-env

# Or print a raw key for scripting / Docker
cargo run -- keygen
```

> [!WARNING]
> Always set a strong random `INGEST_API_KEY` in `.env` before exposing Kuzunoha outside localhost, and never commit `.env` or `telemetry.db*` to Git.

---

## 🚀 Quick Start

### Option 1: Run Locally (Source)

> [!NOTE]
> In **debug** mode (`cargo run`), `rust-embed` reads files dynamically from `frontend/dist`. In **release** mode (`cargo build --release`), `frontend/dist` is embedded into the binary at compile time — always build the frontend before compiling a release binary.

```bash
# 1. Build frontend assets
cd frontend
bun install --frozen-lockfile
bun run build
cd ..

# 2. Auto-generate `.env` + `INGEST_API_KEY` (256-bit CSPRNG, `kzn_...`)
cargo run -- init-env

# 3. Run in development mode
cargo run

# Or build and run the optimized single binary
cargo build --release
./target/release/kuzunoha init-env
./target/release/kuzunoha
```

Open `http://127.0.0.1:8080` in your browser — with `DASHBOARD_SYNC_ENV_KEY=true` (the default), Kuzunoha automatically connects the dashboard UI to `INGEST_API_KEY` from `.env` so **Test Log**, Monitor CRUD, Tickets, Notifications, and AI Resume work out of the box (you can inspect or manually override the key anytime under **Koneksi API** in the sidebar).

### Option 2: Run with Docker Compose (`Dockerfile` or `Dockerfile.singleimg`)

`docker-compose.yml` interpolates `.env` settings (`INGEST_API_KEY`, `RETENTION_DAYS`, `DISCORD_WEBHOOK_URL`, AI provider, SMTP) and stores SQLite data persistently in the `kuzunoha_data` volume at `/data/telemetry.db`:

```bash
# Default multi-stage build (smallest runtime image via debian:bookworm-slim)
docker compose up -d --build
docker compose logs -f kuzunoha

# Or use the single-base-image build (`Dockerfile.singleimg`, single FROM stage)
KUZUNOHA_DOCKERFILE=Dockerfile.singleimg docker compose up -d --build
```

To build or run the container images directly:

```bash
# Multi-stage vs single-image local build
docker build -f Dockerfile -t kuzunoha:latest .
docker build -f Dockerfile.singleimg -t kuzunoha:singleimg .

docker run -d \
  --name kuzunoha \
  -p 8080:8080 \
  -e INGEST_API_KEY="replace-with-a-strong-secret" \
  -v kuzunoha_data:/data \
  ghcr.io/andrazero121/kuzunoha:latest
```

---

## 📡 API Reference

| Method & Path | Auth (`x-api-key`) | Description |
| :--- | :---: | :--- |
| `GET /api/v1/health` | No | Service health & crate version (`{"status":"ok","version":"..."}`) |
| `GET /api/v1/config` | No | Dashboard `.env` sync status, masked `INGEST_API_KEY`, and key sync when enabled |
| `POST /api/v1/ingest` | **Yes** | Ingest logs (`service`, `level`, `message`, optional `ticket_id`, `trace_id`, `environment`, `host`, `metadata`; auto-creates `KZN-...` Ticket ID for `ERROR`/`FATAL`) → `202 Accepted` |
| `GET /api/v1/stream` | No | Real-time SSE stream with optional filters (`?level=&service=&ticket_id=&environment=&q=&logs_only=true`) |
| `GET /api/v1/logs` | No | Query SQLite logs (`?limit=100&level=&service=&ticket_id=&trace_id=&environment=&q=`) |
| `GET /api/v1/logs/export` | No | Download matching logs (`?format=ndjson|csv`) |
| `GET /api/v1/tickets` | No | List correlated incident tickets (`?status=&service=&q=`) |
| `PATCH /api/v1/tickets/{ticket_id}` | **Yes** | Update ticket lifecycle status (`OPEN`, `ACKNOWLEDGED`, `RESOLVED`) and notes |
| `GET /api/v1/notifications` | No | List masked Discord Webhook channels & recent delivery audit history |
| `POST /api/v1/notifications/channels` | **Yes** | Add a Discord Webhook channel with event triggers & cooldown |
| `PATCH` / `DELETE /api/v1/notifications/channels/{id}` | **Yes** | Update or remove a Discord Webhook channel |
| `POST /api/v1/notifications/channels/{id}/test` | **Yes** | Send a live Discord test embed |
| `POST /api/v1/notifications/send` | **Yes** | Dispatch a custom manual Discord notification |
| `GET /api/v1/digest` | No | Fetch masked AI/SMTP settings & archived AI telemetry digests |
| `PUT /api/v1/digest/settings` | **Yes** | Configure AI provider (`openai`, `gemini`, `anthropic`, `fallback`) & optional SMTP |
| `POST /api/v1/digest/generate` | **Yes** | Generate an AI telemetry digest (with optional immediate SMTP/Discord delivery) |
| `POST /api/v1/digest/{id}/email` / `discord` | **Yes** | Deliver a saved digest via SMTP email or Discord |
| `GET /api/v1/monitors` | No | List monitors with `uptime_pct`, `avg_latency_ms`, `latest_check`, and `recent_checks` |
| `POST /api/v1/monitors` | **Yes** | Create a new HTTP/HTTPS monitor target → `201 Created` |
| `PATCH /api/v1/monitors/{id}` | **Yes** | Update `name`, `url`, or `active` state |
| `DELETE /api/v1/monitors/{id}` | **Yes** | Delete monitor and cascade-delete its `uptime_checks` → `204 No Content` |
| `POST /api/v1/monitors/{id}/check` | **Yes** | Run an immediate HTTP + SSL check and broadcast the result via SSE |

### Example: Stream Local Log Files via CLI (`kuzunoha tail`)

```bash
kuzunoha tail /var/log/app.log --service auth-api --env prod --url http://127.0.0.1:8080
docker logs -f api 2>&1 | kuzunoha tail --service checkout-api --env prod
```

### Example: Ingest a Log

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

### Example: Subscribe to Live SSE Stream

```bash
curl -N http://127.0.0.1:8080/api/v1/stream
```

<details>
<summary>📦 View SSE JSON Event Payloads (<code>Log</code> &amp; <code>Uptime</code>)</summary>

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

</details>

---

## 🗄️ Database Schema (SQLite)

Tables and indexes are initialized automatically on startup (`init_db` in `src/main.rs`):

| Table | Key Columns | Notes |
| :--- | :--- | :--- |
| `logs` | `id`, `service`, `level`, `message`, `metadata`, `created_at` | Indexed by `created_at` and `(service, level)` |
| `monitors` | `id`, `name`, `url` (`UNIQUE`), `active` | Seeds `"Rust Lang Official"` only when empty |
| `uptime_checks` | `id`, `monitor_id`, `is_up`, `status_code`, `latency_ms`, `ssl_days_remaining`, `error_message`, `checked_at` | `ON DELETE CASCADE` to `monitors(id)`, indexed by `(monitor_id, checked_at)` |

---

## 🧪 Development & Verification

| Target | Commands |
| :--- | :--- |
| 🦀 **Backend** | `cargo fmt --check` · `cargo clippy --all-targets -- -D warnings` · `cargo test --locked` |
| 🎨 **Frontend** | `cd frontend && bun run check && bunx tsc --noEmit && bun run build` |

---

## 🤖 CI/CD & GitHub Releases

- 🔍 **CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml))** — Runs Biome check, TypeScript check, Vite build, `cargo fmt`, `cargo clippy`, `cargo test --locked`, CLI smoke checks, `docker compose config -q`, and build verification for both `Dockerfile` and `Dockerfile.singleimg`.
- 📦 **Release ([`.github/workflows/release.yml`](.github/workflows/release.yml))** — Triggered on tags matching `v*` (e.g., `v0.3.0`): builds, smoke-checks, and packages `kuzunoha-<tag>-linux-x86_64.tar.gz` + `.sha256`, pushes both `Dockerfile` and `Dockerfile.singleimg` container images to `ghcr.io/andrazero121/kuzunoha`, extracts matching `CHANGELOG.md` notes, and publishes the GitHub Release.

```bash
git tag -a v0.3.0 -m "Release v0.3.0"
git push origin v0.3.0
```

---

## 📁 Project Structure

```text
.
├── .github/workflows/
│   ├── ci.yml                  # Frontend, Rust, Compose & multi/single Dockerfile CI
│   └── release.yml             # Release binary archive, GHCR multi/singleimg & Release
├── Cargo.toml                  # Rust dependencies (Edition 2024)
├── Dockerfile                  # Multi-stage Bun + Rust + Debian slim build
├── Dockerfile.singleimg        # Single-stage self-contained Rust + Bun container build
├── docker-compose.yml          # Compose deployment with `/data` & optional `Dockerfile.singleimg`
├── .env.example                # Environment template
├── CHANGELOG.md                # Release history & unreleased changes
├── README.md                   # Project overview & backend/ops documentation
├── src/
│   ├── cli.rs                  # CLI keygen, init-env, tail, --help & --version subcommands
│   ├── tail.rs                 # Live file & stdin log shipper into POST /api/v1/ingest
│   ├── main.rs                 # Entrypoint, SQLite init & migrations, router & shutdown
│   ├── models.rs               # Shared API & SQLite models (logs, tickets, alerts, digests)
│   ├── state.rs                # AppState (pool, key, mpsc/broadcast, shutdown signal)
│   ├── services/               # `ai.rs` (multi-provider digest), `mailer.rs` (SMTP rustls)
│   ├── handlers/               # `assets.rs`, `dashboard.rs`, `digest.rs`, `ingest.rs`, `notifications.rs`, `stream.rs`, `tickets.rs`
│   └── workers/                # `digest_scheduler.rs`, `log_writer.rs`, `notifier.rs`, `retention.rs`, `uptime_poller.rs`
└── frontend/                   # React + Shadcn UI + Recharts + Motion + Toastr (see `frontend/README.md`)
```

---

<p align="center">Made with ❤️ from <a href="https://github.com/AndraZero121">AndraZero121</a></p>
