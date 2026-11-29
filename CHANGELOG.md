# 📋 Changelog

All notable changes to **Kuzunoha** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [0.3.0] - 2026-11-29

### ✨ Added
- **Better Logs & Incident Ticket Lifecycle (`src/handlers/ingest.rs`, `src/workers/log_writer.rs`, `src/handlers/tickets.rs`, `frontend/src/routes/logs.tsx`)**:
  - Extended `logs` schema with safe additive SQLite migrations (`ticket_id`, `trace_id`, `environment`, `host`) and indexed queries.
  - Auto-generates `KZN-YYYYMMDD-XXXXXX` Ticket IDs for incoming `ERROR`/`FATAL` logs (or accepts client-supplied IDs), correlates hit counts in SQLite `tickets`, reopens `RESOLVED` tickets on regression, and adds an interactive Incident Tickets manager + `NDJSON`/`CSV` log export.
- **Server-Filtered Streaming Logs & CLI Shipper (`src/handlers/stream.rs`, `src/tail.rs`, `frontend/src/routes/stream.tsx`)**:
  - Added server-side SSE filtering (`level`, `service`, `ticket_id`, `environment`, `q`, `logs_only`) on `GET /api/v1/stream` plus a dedicated `/stream` Live Tail console with follow/pause and live `logs/s` metrics.
  - Added `kuzunoha tail` / `ship` CLI command supporting live log file tailing (with rotation handling) and `stdin` streaming with JSON/logfmt severity parsing.
- **Send Notification — Discord Webhook Alert Engine (`src/workers/notifier.rs`, `src/handlers/notifications.rs`, `frontend/src/routes/notifications.tsx`)**:
  - Added backend Discord Webhook worker for monitor outages/recoveries, SSL `<= 14d` expiry, and `ERROR`/`FATAL` ticket alerts with per-channel cooldown deduplication, masked webhook previews, Test/Manual dispatch, and SQLite delivery audit logs.
- **Mailer Resume with AI & Retention (`src/services/ai.rs`, `src/services/mailer.rs`, `src/workers/digest_scheduler.rs`, `src/workers/retention.rs`, `frontend/src/routes/digest.tsx`)**:
  - Multi-provider AI telemetry digest generator (OpenAI-compatible / Groq / Ollama, Google Gemini, Anthropic Claude, and offline statistical fallback) with safe React Markdown preview, optional `lettre` (`rustls`) SMTP delivery, optional scheduled dispatch, and SQLite retention pruning (`RETENTION_DAYS`, preserving unresolved ticket logs).
- **Root `.env` UI Key Sync, Hover Info Tooltips & UI Rewrite (`src/handlers/dashboard.rs`, `src/handlers/ingest.rs`, `frontend/src/`)**:
  - Added `GET /api/v1/config` and `DASHBOARD_SYNC_ENV_KEY` (enabled by default) so the web console connects directly to `INGEST_API_KEY` from root `.env` out-of-the-box without manual key copy-paste.
  - Fixed `Test Log` modal errors hiding behind `<dialog>` Top Layer by displaying prominent inline `role="alert"` banners (`InlineAlert`), JSON validation hints, quick severity presets, and returning JSON error diagnostics on HTTP `401`.
  - Rewrote all console views (`/`, `/stream`, `/monitors`, `/logs`, `/notifications`, `/digest`) with cleaner Indonesian copy, `InfoHint` hover/focus/tap `(i)` tooltips across key metrics & fields, interactive 24-probe Heartbeat timelines with P95 latency, and 12-probe pulse columns.
- **Containers & CI/CD (`Dockerfile.singleimg`, `docker-compose.yml`, `.github/workflows/`)**:
  - Added `Dockerfile.singleimg` as a self-contained single-stage image option (`FROM rust:1-bookworm`) alongside the multi-stage `Dockerfile`.
  - Updated `docker-compose.yml` to support `KUZUNOHA_DOCKERFILE`, v0.3.0 notification/AI/SMTP/retention env vars, and `/api/v1/health` checks.
  - Updated `.github/workflows/ci.yml` and `.github/workflows/release.yml` to validate Compose syntax, build both `Dockerfile` and `Dockerfile.singleimg`, and publish both GHCR image variants plus tarballs.

---

## [0.2.1] - 2026-11-28

### 🎨 Brand & UI Polish
- **Brand Emblem & Favicon (`frontend/public/kuzunoha.webp`)**:
  - Updated the website favicon (`frontend/index.html`), sidebar/drawer logo, footer logo (`frontend/src/components/AppShell.tsx`), and repository `README.md` / `frontend/README.md` headers to use `kuzunoha.webp`.
  - Added explicit `width`/`height` dimensions, accessible `alt` handling for collapsed vs expanded sidebar states, and `loading="lazy"` for the footer emblem.
- **UI Decluttering**:
  - Removed the `Error Toasts` switch from the sidebar `Telemetry Controls` section while keeping real-time `ERROR`/`FATAL` Toastr notifications active automatically.
  - Removed the `· Instant Check supported` subtitle text next to `Monitored Endpoints` on the Overview page, keeping `30s background poll`.

---

## [0.2.0] - 2026-11-28

### ✨ Added
- **CLI Key Generator (`src/cli.rs`)**:
  - `kuzunoha keygen` generates a 256-bit cryptographically random `INGEST_API_KEY` (`kzn_` + 64 hex characters) via `rustls` (`ring` CSPRNG) with `--write-env` / `-w`, `--env-file <PATH>`, `--quiet` / `-q`, and `kuzunoha init-env` shortcut (writing `.env` with `0600` permissions on Unix).
  - `kuzunoha --help` / `-h` and `kuzunoha --version` / `-V` CLI flags without initializing SQLite or Tokio.
- **Dashboard REST APIs (`src/handlers/dashboard.rs`)**:
  - `GET /api/v1/health` — returns service health and crate version.
  - `GET /api/v1/logs` — queries persisted SQLite logs with `limit`, `level`, `service`, and escaped `LIKE` search (`q`), plus `level_counts`.
  - `GET /api/v1/monitors` — lists monitors enriched with `uptime_pct`, `avg_latency_ms`, `latest_check`, and chronological `recent_checks`.
  - `POST /api/v1/monitors`, `PATCH /api/v1/monitors/{id}`, `DELETE /api/v1/monitors/{id}`, and `POST /api/v1/monitors/{id}/check` protected by `ApiKeyAuth` (`x-api-key`).
- **Sleek Sidebar & Shadcn UI Frontend (`frontend/`)**:
  - Collapsible desktop sidebar (`248px` ↔ `68px` icon rail) and native `<dialog>` slide-over mobile navigation drawer.
  - Shadcn UI components (`Button`, `Card`, `Badge`, `Input`, `Textarea`, `Label`, `Select`, `Switch`, `Separator`, `Tooltip`, `Chart`) built on `radix-ui` and Tailwind CSS v4.
  - Real-time Recharts visualizations (`Real-Time Probe Latency` `AreaChart` with failed-check markers and `Live Log Throughput` stacked severity `BarChart`).
  - Motion (`motion/react`) transitions wrapped in `<MotionConfig reducedMotion="user">`.
  - Toastr notifications for live outages, recoveries, `<= 14d` SSL warnings, `ERROR`/`FATAL` logs, and API actions (`escapeHtml: true`).
  - Routes for Overview (`/`), Monitors (`/monitors`), and Log Explorer (`/logs`), plus native `<dialog>` modals for API key config, live test log dispatch, log JSON inspection, and delete confirmation.
- **Responsive Multi-Viewport Polish & Footer**:
  - Responsive layout adjustments across mobile (`375px`), portrait/landscape tablet (`768px`–`1024px`), and desktop (`1280px+`) using `@container` queries and fluid `clamp()` headings.
  - Aligned numeric count pills (`.kz-count-pill`) across sidebar nav badges and log filter buttons.
  - Updated footer credit (`Made with ❤️ from AndraZero121`).
- **Documentation & Release Pipeline**:
  - Updated root `README.md` and `frontend/README.md` with CLI keygen docs, responsive layout tables, API reference, and frontend component guides.
  - Updated `Dockerfile` to use `ENTRYPOINT ["/usr/local/bin/kuzunoha"]` so container CLI subcommands (`docker run --rm ... keygen`) work directly, and updated `.github/workflows/release.yml` to bundle `CHANGELOG.md` and attach changelog release notes.

### 🐛 Fixed
- Enabled `DialogPortalContext` inside `NativeDialog` so Radix `SelectContent` portals into the `<dialog.showModal()>` Top Layer instead of behind its backdrop.
- Restored Toastr left padding (`3.1rem`) so Toastr status icons do not overlap notification text.
- Bypassed `HTTP_PROXY` automatically for loopback monitor URLs (`127.0.0.1`, `localhost`, `::1`) in `uptime_poller.rs`.
- Wrapped custom CSS component rules inside `@layer components` so Tailwind utility classes (`pl-9`, `px-2`) take precedence cleanly.

---

## [0.1.0] - 2026-11-28

### ✨ Added
- Core Rust telemetry server (`axum 0.8`, `tokio`, `sqlx 0.9` SQLite) with `POST /api/v1/ingest`, `GET /api/v1/stream` (SSE), and embedded static asset serving (`rust-embed` with `allow_missing = true`).
- Batched `log_writer` (`100` rows or `500 ms`) with full buffer flush on graceful shutdown (`Ctrl+C` / `SIGTERM`).
- Concurrent `uptime_poller` (`30 s` interval, `16` max concurrent checks) with X.509 SSL leaf certificate expiry inspection (`SslInspectorVerifier` reporting negative days on expired certs, IPv4/IPv6 support, and explicit `rustls` `ring` provider initialization).
- SQLite initialization with `foreign_keys = ON`, `WAL` mode, `busy_timeout = 5s`, indexes, and empty-table monitor seeding.
- Multi-stage `Dockerfile`, `docker-compose.yml`, `.env.example`, `.gitignore`, `.dockerignore`, and GitHub Actions CI (`ci.yml`) & Release (`release.yml`) workflows.

[Unreleased]: https://github.com/AndraZero121/kuzunoha/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/AndraZero121/kuzunoha/compare/v0.2.1...v0.3.0
[0.2.1]: https://github.com/AndraZero121/kuzunoha/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/AndraZero121/kuzunoha/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/AndraZero121/kuzunoha/releases/tag/v0.1.0
