<p align="center">
  <img src="public/kuzunoha.webp" alt="Kuzunoha logo" width="120" height="120" style="border-radius: 14px;" />
</p>

# 🎨 Kuzunoha Frontend — Real-Time Telemetry Console

> **Interactive Web UI** for the **Kuzunoha** Self-Hosted Real-Time Uptime & Log Telemetry Dashboard — built with **React 19**, **TanStack Router**, **Shadcn UI** (`radix-ui` + Tailwind CSS v4), **Recharts**, **Motion (`motion/react`)**, **Toastr**, and **Lucide Icons**.

---

## ✨ Features & UI Capabilities

- 🧭 **Collapsible Sidebar & Mobile Drawer** — Sleek architectural sidebar on desktop (`248px` ↔ `68px` icon rail) and native `<dialog>` slide-over drawer on mobile, paired with a compact single-row top bar and structured telemetry footer.
- 📈 **Real-Time Charts (`Recharts` + Shadcn `ChartContainer`)** — Live HTTP probe latency `AreaChart` (with failed-check markers, monitor selector, Latest/Avg/Peak/Window UP stats) and rolling live log severity `BarChart`.
- 📡 **Live SSE Stream (`EventSource`) & `/stream` Console** — Global live stream plus a dedicated server-filtered `/stream` tail console with `logs/s` throughput, follow/pause controls, and buffer management.
- 🛡️ **Uptime & SSL Monitor Console (`/monitors`)** — Add HTTP/HTTPS monitors, run instant on-demand checks, pause/resume polling, and remove targets via native `<dialog>` confirmation modals.
- 🔍 **Better Logs & Incident Tickets (`/logs`)** — Filter SQLite logs across severity, service, `Ticket ID`, `Trace ID`, and environment, export `NDJSON`/`CSV`, inspect structured metadata, and manage auto-generated `KZN-...` tickets (`OPEN` / `ACKNOWLEDGED` / `RESOLVED`).
- 🔔 **Discord Send Notification (`/notifications`) & Toastr Alerts** — Manage backend Discord Webhook channels with cooldown rules, test/manual dispatch, delivery audit history, and live Toastr alerts.
- 🤖 **Mailer Resume with AI (`/digest`)** — Generate telemetry & ticket summaries via OpenAI-compatible APIs, Google Gemini, Anthropic Claude, or offline statistical fallback, preview safely in React, and optionally email via SMTP (`rustls`).
- 🌗 **Adaptive Theme & Accessibility** — System / Light / Dark switcher using CSS `color-scheme` and `light-dark()`, `<MotionConfig reducedMotion="user">`, `@container` responsive tables, and native modal `<dialog>` top-layer focus containment.
- 📱 **Multi-Viewport Responsive Design** — Tested across mobile (`375px`), tablet (`768px`), and desktop (`1280px+`) with fluid `clamp()` headings, `2×2`→`4×1` metric grids, and `@container` stacked table cards (`<680px` / `<760px`).

---

## 📱 Responsive Breakpoints

| Viewport | Layout Behavior |
| :--- | :--- |
| 📱 **Mobile (`< 640px`)** | Native `<dialog>` slide-over drawer, `2×2` metric strip, `3×2` log level filter grid, and stacked card tables |
| 📲 **Tablet (`640px – 1023px`)** | Drawer navigation, 2-column monitor cards, full-width stacked Recharts cards (`< 1024px`), and balanced `2`-col forms |
| 🖥️ **Desktop (`>= 1024px`)** | Collapsible sidebar (`248px` ↔ `68px`), `4×1` metric bar, `7 + 5` side-by-side real-time charts, and full data tables |

---

## 🧰 Tech Stack

| Layer | Package / Tool | Purpose |
| :--- | :--- | :--- |
| ⚛️ **UI Framework** | `react` (`^19.2.0`), `react-dom` | Component rendering & hooks |
| 🧩 **Design System** | `radix-ui`, `class-variance-authority`, `tailwind-merge`, `clsx` | Shadcn UI components (`Button`, `Card`, `Badge`, `Select`, `Switch`, `Tooltip`) |
| 📊 **Real-Time Charts** | `recharts` (`^3.11.2`) | Live probe latency `AreaChart` & log severity `BarChart` |
| 🧭 **Routing** | `@tanstack/react-router` | Type-safe file-based SPA routes (`/`, `/monitors`, `/logs`) |
| 🎬 **Animations** | `motion` (`motion/react`) | Reduced-motion-aware sidebar, tab, and feed transitions |
| 🔔 **Alerts** | `toastr` + `jquery` | Non-blocking toast alerts with HTML escaping (`escapeHtml: true`) |
| 🎯 **Icons** | `lucide-react` | Accessible inline SVG telemetry & status icons |
| 🎨 **Styling** | `tailwindcss` (`@tailwindcss/vite`) | Zinc architectural design tokens + CSS `light-dark()` |
| ⚡ **Bundler & Lint** | `vite` (`^8.0.0`), `@biomejs/biome`, `typescript` | Fast bundling, proxy dev server, formatting, and strict checks |

---

## 📁 Directory Structure

```text
frontend/
├── index.html                        # Root HTML (`color-scheme: light dark`, `kuzunoha.webp` favicon)
├── package.json                      # Bun scripts & dependencies
├── vite.config.ts                    # Vite config + `/api` proxy to `127.0.0.1:8080`
├── biome.json                        # Biome formatter & linter rules
├── public/
│   └── kuzunoha.webp                 # Brand logo, website favicon, sidebar & footer icon
└── src/
    ├── main.tsx                      # React root mount
    ├── router.tsx                    # TanStack Router instance
    ├── styles.css                    # Design tokens, Toastr theme, `@container` tables, `<dialog>`
    ├── lib/
    │   ├── api.ts                    # Typed fetch helpers for `/api/v1/*`
    │   ├── format.ts                 # `Intl` timestamp, relative time, SSL & JSON helpers
    │   ├── jquery-shim.ts            # Global `$` / `jQuery` initialization for Toastr
    │   ├── telemetry-context.tsx     # Shared state, SSE subscriber, theme & alert rules
    │   ├── toast.ts                  # Configured Toastr wrapper (`notify.*`)
    │   └── types.ts                  # TypeScript models matching Rust backend payloads
    ├── components/
    │   ├── ui/                       # Shadcn UI primitives (`Button`, `Card`, `Badge`, `Chart`, `Select`, ...)
    │   ├── AppShell.tsx              # Collapsible sidebar, `.env` API key indicator, drawer & footer
    │   ├── ApiKeyDialog.tsx          # Native `<dialog>` for `.env` `INGEST_API_KEY` sync & manual override
    │   ├── Badges.tsx                # Accessible status, SSL, ticket & log level badges
    │   ├── ConfirmDeleteDialog.tsx   # Safe-focus native `<dialog>` delete confirmation
    │   ├── InfoHint.tsx              # Accessible hover/focus/tap `(i)` explainer tooltips
    │   ├── InlineAlert.tsx           # Top-layer-safe inline validation & HTTP error banners
    │   ├── LogInspectorDialog.tsx    # Pretty JSON log, ticket & metadata inspector
    │   ├── MarkdownPreview.tsx       # XSS-safe pure React Markdown digest renderer
    │   ├── MonitorCard.tsx           # Monitor card with 24-probe interactive Heartbeat & actions
    │   ├── NativeDialog.tsx          # Reusable accessible `<dialog>` + portal context wrapper
    │   ├── TelemetryCharts.tsx       # Real-time Recharts latency AreaChart (with P95) & log BarChart
    │   └── TestLogDialog.tsx         # Live `POST /api/v1/ingest` dispatcher with presets & inline alerts
    └── routes/
        ├── __root.tsx                # `<MotionConfig>`, `<TelemetryProvider>`, `<AppShell>`
        ├── index.tsx                 # `/` — Overview dashboard & live log feed
        ├── stream.tsx                # `/stream` — Server-filtered SSE Streaming Logs console
        ├── monitors.tsx              # `/monitors` — Monitor CRUD & responsive status table
        ├── logs.tsx                  # `/logs` — Better Logs, Incident Tickets & NDJSON/CSV export
        ├── notifications.tsx         # `/notifications` — Discord Webhook rules & manual alerts
        └── digest.tsx                # `/digest` — Mailer Resume with AI & optional SMTP settings
```

---

## 🚀 Development & Build Commands

> [!TIP]
> Start the Rust backend (`cargo run` in the project root) first so Vite's `/api` proxy (`http://127.0.0.1:8080`) can stream live SSE events and query SQLite during frontend development.

| Command | Description |
| :--- | :--- |
| `bun install` | Install frontend dependencies using `bun.lock` |
| `bun run dev` | Start Vite dev server on `http://localhost:3000` with `/api` proxy |
| `bun run generate-routes` | Regenerate `src/routeTree.gen.ts` after adding/editing routes |
| `bun run check` | Run Biome formatter & linter checks across `src/` |
| `bunx tsc --noEmit` | Run strict TypeScript type-checking |
| `bun run build` | Build production assets into `frontend/dist/` (embedded by Rust) |

---

## 🔗 Related Documentation

- 📘 Root project documentation, Rust backend API, and Docker setup: [`../README.md`](../README.md)
- 📋 Release notes & change history: [`../CHANGELOG.md`](../CHANGELOG.md)
