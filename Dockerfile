# ==============================================================================
# Stage 1: Build Frontend Assets (React + Vite + Tailwind CSS)
# ==============================================================================
FROM oven/bun:1-alpine AS frontend-builder

WORKDIR /app/frontend

COPY frontend/package.json frontend/bun.lock ./
RUN bun install --frozen-lockfile

COPY frontend/ ./
RUN bun run build

# ==============================================================================
# Stage 2: Build Rust Telemetry Binary (with embedded frontend/dist)
# ==============================================================================
FROM rust:1-bookworm AS backend-builder

# cmake diperlukan untuk mengompilasi aws-lc-sys (dependensi reqwest/rustls)
RUN apt-get update \
    && apt-get install -y --no-install-recommends cmake \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Pre-build dependencies agar cache layer Docker optimal
COPY Cargo.toml Cargo.lock ./
RUN mkdir -p src \
    && printf 'fn main() {}\n' > src/main.rs \
    && cargo build --release --locked \
    && rm -rf src

# Build binary aplikasi beserta aset frontend yang sudah di-bundle
COPY src ./src
COPY --from=frontend-builder /app/frontend/dist ./frontend/dist
RUN touch src/main.rs src/handlers/assets.rs && cargo build --release --locked

# ==============================================================================
# Stage 3: Minimal Production Runtime
# ==============================================================================
FROM debian:bookworm-slim AS runtime

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --create-home --home-dir /data --shell /usr/sbin/nologin kuzunoha

WORKDIR /data

COPY --from=backend-builder /app/target/release/kuzunoha /usr/local/bin/kuzunoha
RUN chown -R kuzunoha:kuzunoha /data

ENV BIND_ADDR=0.0.0.0:8080 \
    DATABASE_URL=sqlite:/data/telemetry.db?mode=rwc \
    RETENTION_DAYS=30 \
    DASHBOARD_SYNC_ENV_KEY=true

EXPOSE 8080
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD curl -fsS http://127.0.0.1:8080/api/v1/health >/dev/null || exit 1

USER kuzunoha

ENTRYPOINT ["/usr/local/bin/kuzunoha"]
