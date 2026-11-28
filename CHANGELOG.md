# 📋 Changelog

All notable changes to **Kuzunoha** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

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

[Unreleased]: https://github.com/AndraZero121/kuzunoha/compare/v0.2.1...HEAD
[0.2.1]: https://github.com/AndraZero121/kuzunoha/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/AndraZero121/kuzunoha/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/AndraZero121/kuzunoha/releases/tag/v0.1.0
