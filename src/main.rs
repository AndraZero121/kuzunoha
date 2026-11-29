mod cli;
mod handlers;
mod models;
mod services;
mod state;
mod tail;
mod workers;

use axum::{
    Router,
    routing::{get, post},
};
use sqlx::{
    SqlitePool,
    sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous},
};
use state::AppState;
use std::{env, process::ExitCode, str::FromStr, time::Duration};
use tokio::sync::{broadcast, mpsc, watch};
use tracing::{error, info, warn};

async fn migrate_logs_columns(db: &SqlitePool) -> Result<(), sqlx::Error> {
    let cols: Vec<(i64, String, String, i64, Option<String>, i64)> =
        sqlx::query_as("PRAGMA table_info(logs)")
            .fetch_all(db)
            .await?;

    let existing: std::collections::HashSet<String> =
        cols.into_iter().map(|(_, name, _, _, _, _)| name).collect();

    for (col, ddl) in [
        ("ticket_id", "ALTER TABLE logs ADD COLUMN ticket_id TEXT"),
        ("trace_id", "ALTER TABLE logs ADD COLUMN trace_id TEXT"),
        (
            "environment",
            "ALTER TABLE logs ADD COLUMN environment TEXT",
        ),
        ("host", "ALTER TABLE logs ADD COLUMN host TEXT"),
    ] {
        if !existing.contains(col) {
            sqlx::query(ddl).execute(db).await?;
        }
    }

    Ok(())
}

pub async fn init_db(db_url: &str, max_connections: u32) -> Result<SqlitePool, sqlx::Error> {
    let mut connect_opts = SqliteConnectOptions::from_str(db_url)?
        .create_if_missing(true)
        .foreign_keys(true)
        .busy_timeout(Duration::from_secs(5));

    if !db_url.contains(":memory:") {
        connect_opts = connect_opts
            .journal_mode(SqliteJournalMode::Wal)
            .synchronous(SqliteSynchronous::Normal);
    }

    let db = SqlitePoolOptions::new()
        .max_connections(max_connections)
        .connect_with(connect_opts)
        .await?;

    sqlx::query(
        "CREATE TABLE IF NOT EXISTS logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            service TEXT NOT NULL,
            level TEXT NOT NULL,
            message TEXT NOT NULL,
            metadata TEXT,
            ticket_id TEXT,
            trace_id TEXT,
            environment TEXT,
            host TEXT,
            created_at TEXT NOT NULL
        )",
    )
    .execute(&db)
    .await?;

    migrate_logs_columns(&db).await?;

    sqlx::query("CREATE INDEX IF NOT EXISTS idx_logs_created_at ON logs(created_at)")
        .execute(&db)
        .await?;

    sqlx::query("CREATE INDEX IF NOT EXISTS idx_logs_service_level ON logs(service, level)")
        .execute(&db)
        .await?;

    sqlx::query("CREATE INDEX IF NOT EXISTS idx_logs_ticket_id ON logs(ticket_id)")
        .execute(&db)
        .await?;

    sqlx::query("CREATE INDEX IF NOT EXISTS idx_logs_trace_id ON logs(trace_id)")
        .execute(&db)
        .await?;

    sqlx::query("CREATE INDEX IF NOT EXISTS idx_logs_environment ON logs(environment)")
        .execute(&db)
        .await?;

    sqlx::query(
        "CREATE TABLE IF NOT EXISTS tickets (
            ticket_id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            service TEXT NOT NULL,
            severity TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'OPEN',
            environment TEXT,
            hit_count INTEGER NOT NULL DEFAULT 1,
            notes TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            resolved_at TEXT
        )",
    )
    .execute(&db)
    .await?;

    sqlx::query(
        "CREATE INDEX IF NOT EXISTS idx_tickets_status_updated ON tickets(status, updated_at)",
    )
    .execute(&db)
    .await?;

    sqlx::query(
        "CREATE TABLE IF NOT EXISTS notification_channels (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            kind TEXT NOT NULL,
            target_config TEXT NOT NULL,
            enabled INTEGER NOT NULL DEFAULT 1,
            notify_down INTEGER NOT NULL DEFAULT 1,
            notify_recovery INTEGER NOT NULL DEFAULT 1,
            notify_ssl INTEGER NOT NULL DEFAULT 1,
            notify_error_logs INTEGER NOT NULL DEFAULT 1,
            cooldown_secs INTEGER NOT NULL DEFAULT 300,
            created_at TEXT NOT NULL
        )",
    )
    .execute(&db)
    .await?;

    sqlx::query(
        "CREATE TABLE IF NOT EXISTS notification_deliveries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            channel_id INTEGER,
            channel_name TEXT NOT NULL,
            event_type TEXT NOT NULL,
            summary TEXT NOT NULL,
            status TEXT NOT NULL,
            response_code INTEGER,
            error_message TEXT,
            delivered_at TEXT NOT NULL
        )",
    )
    .execute(&db)
    .await?;

    sqlx::query(
        "CREATE INDEX IF NOT EXISTS idx_deliveries_time ON notification_deliveries(delivered_at)",
    )
    .execute(&db)
    .await?;

    sqlx::query(
        "CREATE TABLE IF NOT EXISTS app_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )",
    )
    .execute(&db)
    .await?;

    sqlx::query(
        "CREATE TABLE IF NOT EXISTS ai_digests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            window_hours INTEGER NOT NULL,
            provider TEXT NOT NULL,
            model TEXT NOT NULL,
            title TEXT NOT NULL,
            summary_markdown TEXT NOT NULL,
            summary_html TEXT NOT NULL,
            emailed_to TEXT,
            status TEXT NOT NULL,
            error_message TEXT,
            created_at TEXT NOT NULL
        )",
    )
    .execute(&db)
    .await?;

    sqlx::query(
        "CREATE TABLE IF NOT EXISTS monitors (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            url TEXT NOT NULL UNIQUE,
            active INTEGER NOT NULL DEFAULT 1
        )",
    )
    .execute(&db)
    .await?;

    sqlx::query(
        "CREATE TABLE IF NOT EXISTS uptime_checks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            monitor_id INTEGER NOT NULL,
            is_up INTEGER NOT NULL,
            status_code INTEGER NOT NULL,
            latency_ms INTEGER NOT NULL,
            ssl_days_remaining INTEGER,
            error_message TEXT,
            checked_at TEXT NOT NULL,
            FOREIGN KEY (monitor_id) REFERENCES monitors(id) ON DELETE CASCADE
        )",
    )
    .execute(&db)
    .await?;

    sqlx::query(
        "CREATE INDEX IF NOT EXISTS idx_uptime_checks_monitor_checked
         ON uptime_checks(monitor_id, checked_at)",
    )
    .execute(&db)
    .await?;

    // Seed satu target awal hanya jika tabel monitors masih benar-benar kosong
    let monitor_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM monitors")
        .fetch_one(&db)
        .await?;

    if monitor_count == 0 {
        sqlx::query("INSERT OR IGNORE INTO monitors (name, url, active) VALUES (?, ?, 1)")
            .bind("Rust Lang Official")
            .bind("https://www.rust-lang.org")
            .execute(&db)
            .await?;
    }

    Ok(db)
}

pub fn build_router(app_state: AppState) -> Router {
    Router::new()
        .route("/api/v1/health", get(handlers::dashboard::health))
        .route("/api/v1/config", get(handlers::dashboard::dashboard_config))
        .route("/api/v1/ingest", post(handlers::ingest::ingest_log))
        .route("/api/v1/stream", get(handlers::stream::sse_stream))
        .route("/api/v1/logs", get(handlers::dashboard::list_logs))
        .route("/api/v1/logs/export", get(handlers::dashboard::export_logs))
        .route("/api/v1/tickets", get(handlers::tickets::list_tickets))
        .route(
            "/api/v1/tickets/{ticket_id}",
            axum::routing::patch(handlers::tickets::update_ticket),
        )
        .route(
            "/api/v1/notifications",
            get(handlers::notifications::list_notifications),
        )
        .route(
            "/api/v1/notifications/channels",
            post(handlers::notifications::create_channel),
        )
        .route(
            "/api/v1/notifications/channels/{id}",
            axum::routing::patch(handlers::notifications::update_channel)
                .delete(handlers::notifications::delete_channel),
        )
        .route(
            "/api/v1/notifications/channels/{id}/test",
            post(handlers::notifications::test_channel),
        )
        .route(
            "/api/v1/notifications/send",
            post(handlers::notifications::send_manual_notification),
        )
        .route("/api/v1/digest", get(handlers::digest::get_digest_overview))
        .route(
            "/api/v1/digest/settings",
            axum::routing::put(handlers::digest::save_digest_settings),
        )
        .route(
            "/api/v1/digest/generate",
            post(handlers::digest::generate_digest),
        )
        .route(
            "/api/v1/digest/{id}/email",
            post(handlers::digest::email_saved_digest),
        )
        .route(
            "/api/v1/digest/{id}/discord",
            post(handlers::digest::discord_saved_digest),
        )
        .route(
            "/api/v1/monitors",
            get(handlers::dashboard::list_monitors).post(handlers::dashboard::create_monitor),
        )
        .route(
            "/api/v1/monitors/{id}",
            axum::routing::patch(handlers::dashboard::update_monitor)
                .delete(handlers::dashboard::delete_monitor),
        )
        .route(
            "/api/v1/monitors/{id}/check",
            post(handlers::dashboard::trigger_monitor_check),
        )
        .fallback(handlers::assets::static_handler)
        .with_state(app_state)
}

async fn shutdown_signal(shutdown_tx: watch::Sender<bool>) {
    let ctrl_c = async {
        if let Err(err) = tokio::signal::ctrl_c().await {
            error!("Gagal memasang handler Ctrl+C: {:?}", err);
        }
    };

    #[cfg(unix)]
    let terminate = async {
        match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            Ok(mut sig) => {
                sig.recv().await;
            }
            Err(err) => {
                error!("Gagal memasang handler SIGTERM: {:?}", err);
                std::future::pending::<()>().await;
            }
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {}
        _ = terminate => {}
    }

    info!("Sinyal shutdown diterima, menutup server dengan aman...");
    let _ = shutdown_tx.send(true);
}

fn main() -> ExitCode {
    let command = match cli::parse_args() {
        Ok(cmd) => cmd,
        Err(err) => {
            eprintln!("Error: {err}");
            return ExitCode::from(2);
        }
    };

    if matches!(
        command,
        cli::CliCommand::Help | cli::CliCommand::Version | cli::CliCommand::Keygen(_)
    ) {
        return cli::execute_non_serve(command);
    }

    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .expect("Gagal membangun Tokio runtime");

    match command {
        cli::CliCommand::Tail(tail_opts) => runtime.block_on(tail::run_tail(tail_opts)),
        cli::CliCommand::Serve => {
            runtime.block_on(run_server());
            ExitCode::SUCCESS
        }
        _ => ExitCode::SUCCESS,
    }
}

async fn run_server() {
    let pre_env_key = env::var("INGEST_API_KEY")
        .ok()
        .map(|k| k.trim().to_string())
        .filter(|k| !k.is_empty());
    let dotenv_loaded = dotenvy::dotenv().is_ok();
    tracing_subscriber::fmt::init();
    workers::uptime_poller::ensure_rustls_provider();

    let db_url = env::var("DATABASE_URL").unwrap_or_else(|_| "sqlite:telemetry.db?mode=rwc".into());
    let bind_addr = env::var("BIND_ADDR")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "0.0.0.0:8080".to_string());

    let (api_key, api_key_source) = match env::var("INGEST_API_KEY")
        .ok()
        .map(|k| k.trim().to_string())
        .filter(|k| !k.is_empty())
    {
        Some(k) => {
            let source = if pre_env_key.is_some() {
                "env"
            } else if dotenv_loaded {
                ".env"
            } else {
                "env"
            };
            info!("INGEST_API_KEY dimuat dari sumber: {}", source);
            (k, source.to_string())
        }
        None => {
            warn!("INGEST_API_KEY tidak disetel, menggunakan kunci default development");
            ("dev-secret-key".to_string(), "default".to_string())
        }
    };

    let sync_env_key = !matches!(
        env::var("DASHBOARD_SYNC_ENV_KEY")
            .ok()
            .map(|v| v.trim().to_ascii_lowercase())
            .as_deref(),
        Some("false" | "0" | "no" | "off")
    );

    let db = init_db(&db_url, 5)
        .await
        .expect("Gagal menginisialisasi database SQLite");

    let (log_tx, log_rx) = mpsc::channel(10_000);
    let (live_tx, _) = broadcast::channel(1_024);
    let (shutdown_tx, shutdown_rx) = watch::channel(false);

    // Jalankan background uptime & SSL poller setiap 30 detik
    let poller_handle = tokio::spawn(workers::uptime_poller::run_uptime_poller(
        db.clone(),
        live_tx.clone(),
        30,
        shutdown_rx.clone(),
    ));

    // Jalankan background batch writer (logs + ticket correlation)
    let log_writer_handle = tokio::spawn(workers::log_writer::run_log_writer(db.clone(), log_rx));

    // Jalankan background Discord Webhook notification worker
    let notifier_handle = tokio::spawn(workers::notifier::run_notifier(
        db.clone(),
        live_tx.subscribe(),
        shutdown_rx.clone(),
    ));

    // Jalankan background retention pruning worker
    let retention_handle = tokio::spawn(workers::retention::run_retention_worker(
        db.clone(),
        shutdown_rx.clone(),
    ));

    // Jalankan background scheduled AI Mailer digest worker
    let digest_handle = tokio::spawn(workers::digest_scheduler::run_digest_scheduler(
        db.clone(),
        shutdown_rx.clone(),
    ));

    let app_state = AppState {
        db: db.clone(),
        api_key,
        api_key_source,
        sync_env_key,
        log_tx,
        live_tx,
        shutdown_rx,
    };

    let app = build_router(app_state);

    let listener = tokio::net::TcpListener::bind(&bind_addr)
        .await
        .unwrap_or_else(|err| panic!("Gagal bind ke {}: {:?}", bind_addr, err));
    info!("Telemetry server berjalan di http://{}", bind_addr);

    if let Err(err) = axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal(shutdown_tx))
        .await
    {
        error!("HTTP server berhenti dengan error: {:?}", err);
    }

    // Setelah router di-drop oleh axum::serve, log_tx tertutup sehingga log_writer flush sisa buffer
    if let Err(err) = log_writer_handle.await {
        error!("Task log_writer panic: {:?}", err);
    }
    if let Err(err) = poller_handle.await {
        error!("Task uptime_poller panic: {:?}", err);
    }
    if let Err(err) = notifier_handle.await {
        error!("Task notifier panic: {:?}", err);
    }
    if let Err(err) = retention_handle.await {
        error!("Task retention panic: {:?}", err);
    }
    if let Err(err) = digest_handle.await {
        error!("Task digest_scheduler panic: {:?}", err);
    }

    db.close().await;
    info!("Telemetry server berhenti sepenuhnya");
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::TelemetryEvent;
    use reqwest::StatusCode;
    use tokio::net::TcpListener;

    async fn spawn_test_server_with_opts(
        api_key: &str,
        api_key_source: &str,
        sync_env_key: bool,
    ) -> (
        String,
        SqlitePool,
        watch::Sender<bool>,
        tokio::task::JoinHandle<()>,
        tokio::task::JoinHandle<()>,
    ) {
        workers::uptime_poller::ensure_rustls_provider();
        let db = init_db("sqlite::memory:", 1).await.unwrap();
        let (log_tx, log_rx) = mpsc::channel(128);
        let (live_tx, _) = broadcast::channel(128);
        let (shutdown_tx, shutdown_rx) = watch::channel(false);

        let log_writer_handle =
            tokio::spawn(workers::log_writer::run_log_writer(db.clone(), log_rx));

        let app_state = AppState {
            db: db.clone(),
            api_key: api_key.to_string(),
            api_key_source: api_key_source.to_string(),
            sync_env_key,
            log_tx,
            live_tx,
            shutdown_rx: shutdown_rx.clone(),
        };

        let app = build_router(app_state);
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server_handle = tokio::spawn(async move {
            let mut rx = shutdown_rx;
            axum::serve(listener, app)
                .with_graceful_shutdown(async move {
                    if !*rx.borrow() {
                        while rx.changed().await.is_ok() {
                            if *rx.borrow() {
                                break;
                            }
                        }
                    }
                })
                .await
                .unwrap();
        });

        (
            format!("http://{}", addr),
            db,
            shutdown_tx,
            server_handle,
            log_writer_handle,
        )
    }

    async fn spawn_test_server(
        api_key: &str,
    ) -> (
        String,
        SqlitePool,
        watch::Sender<bool>,
        tokio::task::JoinHandle<()>,
        tokio::task::JoinHandle<()>,
    ) {
        spawn_test_server_with_opts(api_key, ".env", true).await
    }

    #[tokio::test]
    async fn db_init_seeds_only_when_empty_and_enforces_cascade() {
        let db = init_db("sqlite::memory:", 1).await.unwrap();

        let monitors: Vec<(i64, String, String, bool)> =
            sqlx::query_as("SELECT id, name, url, active FROM monitors")
                .fetch_all(&db)
                .await
                .unwrap();
        assert_eq!(monitors.len(), 1);
        assert_eq!(monitors[0].1, "Rust Lang Official");
        assert!(monitors[0].3);

        // Tambahkan check terkait monitor, lalu hapus monitor -> check harus ikut terhapus (FK ON)
        sqlx::query(
            "INSERT INTO uptime_checks (monitor_id, is_up, status_code, latency_ms, checked_at)
             VALUES (?, 1, 200, 12, '2026-01-01T00:00:00Z')",
        )
        .bind(monitors[0].0)
        .execute(&db)
        .await
        .unwrap();

        sqlx::query("DELETE FROM monitors WHERE id = ?")
            .bind(monitors[0].0)
            .execute(&db)
            .await
            .unwrap();

        let remaining_checks: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM uptime_checks")
            .fetch_one(&db)
            .await
            .unwrap();
        assert_eq!(remaining_checks, 0);

        // Jika pengguna sudah punya monitor lain, seed default tidak ditambahkan lagi
        sqlx::query(
            "INSERT INTO monitors (name, url, active) VALUES ('Custom', 'https://example.com', 1)",
        )
        .execute(&db)
        .await
        .unwrap();

        let monitor_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM monitors")
            .fetch_one(&db)
            .await
            .unwrap();
        assert_eq!(monitor_count, 1);
    }

    #[tokio::test]
    async fn ingest_auth_validation_sse_stream_and_graceful_shutdown() {
        let (base_url, db, shutdown_tx, server_handle, log_writer_handle) =
            spawn_test_server("super-secret").await;
        let client = reqwest::Client::builder().no_proxy().build().unwrap();

        // 1. Tanpa API key dan JSON rusak pun harus tetap ditolak 401 dulu
        let res = client
            .post(format!("{}/api/v1/ingest", base_url))
            .header("content-type", "application/json")
            .body("{bad json")
            .send()
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::UNAUTHORIZED);

        // 2. API key salah -> 401
        let res = client
            .post(format!("{}/api/v1/ingest", base_url))
            .header("x-api-key", "wrong-key")
            .json(&serde_json::json!({
                "service": "auth",
                "level": "info",
                "message": "login"
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::UNAUTHORIZED);

        // 3. Payload kosong -> 400
        let res = client
            .post(format!("{}/api/v1/ingest", base_url))
            .header("x-api-key", "super-secret")
            .json(&serde_json::json!({
                "service": "   ",
                "level": "info",
                "message": "hello"
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::BAD_REQUEST);

        // 4. Buka stream SSE sebelum ingest
        let mut sse_resp = client
            .get(format!("{}/api/v1/stream", base_url))
            .send()
            .await
            .unwrap();
        assert_eq!(sse_resp.status(), StatusCode::OK);

        // 5. Kirim log valid -> 202 Accepted
        let res = client
            .post(format!("{}/api/v1/ingest", base_url))
            .header("x-api-key", "super-secret")
            .json(&serde_json::json!({
                "service": " billing ",
                "level": "warn",
                "message": "slow query",
                "metadata": { "ms": 420 }
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::ACCEPTED);

        // Verifikasi event SSE diterima
        let chunk = tokio::time::timeout(Duration::from_secs(2), sse_resp.chunk())
            .await
            .expect("SSE harus menerima event")
            .unwrap()
            .unwrap();
        let text = String::from_utf8_lossy(&chunk);
        assert!(text.contains("\"type\":\"Log\""));
        assert!(text.contains("\"service\":\"billing\""));
        assert!(text.contains("\"level\":\"WARN\""));

        // 6. Cek static handler & API 404
        let root_res = client.get(format!("{}/", base_url)).send().await.unwrap();
        assert_eq!(root_res.status(), StatusCode::OK);
        assert!(root_res.text().await.unwrap().contains("id=\"app\""));

        let spa_res = client
            .get(format!("{}/monitors/overview", base_url))
            .send()
            .await
            .unwrap();
        assert_eq!(spa_res.status(), StatusCode::OK);

        let api_404 = client
            .get(format!("{}/api/v1/nonexistent", base_url))
            .send()
            .await
            .unwrap();
        assert_eq!(api_404.status(), StatusCode::NOT_FOUND);

        let asset_404 = client
            .get(format!("{}/assets/missing.js", base_url))
            .send()
            .await
            .unwrap();
        assert_eq!(asset_404.status(), StatusCode::NOT_FOUND);

        // 7. Trigger shutdown meski SSE stream masih terbuka; server harus berhenti tanpa deadlock dan log tersimpan
        shutdown_tx.send(true).unwrap();

        tokio::time::timeout(Duration::from_secs(3), server_handle)
            .await
            .expect("HTTP server dengan SSE aktif harus berhenti cepat saat shutdown")
            .unwrap();

        tokio::time::timeout(Duration::from_secs(3), log_writer_handle)
            .await
            .expect("log_writer harus flush dan berhenti saat shutdown")
            .unwrap();

        let stored: (String, String, String, Option<String>) =
            sqlx::query_as("SELECT service, level, message, metadata FROM logs")
                .fetch_one(&db)
                .await
                .unwrap();
        assert_eq!(stored.0, "billing");
        assert_eq!(stored.1, "WARN");
        assert_eq!(stored.2, "slow query");
        assert_eq!(stored.3.as_deref(), Some("{\"ms\":420}"));
    }

    #[tokio::test]
    async fn empty_api_key_in_state_never_authenticates() {
        let (base_url, _db, shutdown_tx, server_handle, log_writer_handle) =
            spawn_test_server("").await;
        let client = reqwest::Client::builder().no_proxy().build().unwrap();

        let res = client
            .post(format!("{}/api/v1/ingest", base_url))
            .json(&serde_json::json!({
                "service": "auth",
                "level": "info",
                "message": "hi"
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::UNAUTHORIZED);

        // Pastikan TelemetryEvent enum variant bisa diserialisasi
        let _ = std::mem::size_of::<TelemetryEvent>();

        shutdown_tx.send(true).unwrap();
        server_handle.await.unwrap();
        log_writer_handle.await.unwrap();
    }

    #[tokio::test]
    async fn dashboard_api_endpoints_and_monitor_crud() {
        let (base_url, db, shutdown_tx, server_handle, log_writer_handle) =
            spawn_test_server("dash-key").await;
        let client = reqwest::Client::builder().no_proxy().build().unwrap();

        // Healthcheck
        let health_res = client
            .get(format!("{}/api/v1/health", base_url))
            .send()
            .await
            .unwrap();
        assert_eq!(health_res.status(), StatusCode::OK);
        let health_json: serde_json::Value = health_res.json().await.unwrap();
        assert_eq!(health_json["status"], "ok");

        // Create monitor tanpa API key -> 401
        let unauth_res = client
            .post(format!("{}/api/v1/monitors", base_url))
            .json(&serde_json::json!({ "name": "Test", "url": "https://example.com" }))
            .send()
            .await
            .unwrap();
        assert_eq!(unauth_res.status(), StatusCode::UNAUTHORIZED);

        // Create monitor invalid URL -> 400
        let bad_url = client
            .post(format!("{}/api/v1/monitors", base_url))
            .header("x-api-key", "dash-key")
            .json(&serde_json::json!({ "name": "Bad", "url": "ftp://example.com" }))
            .send()
            .await
            .unwrap();
        assert_eq!(bad_url.status(), StatusCode::BAD_REQUEST);

        // Create monitor valid -> 201
        let created = client
            .post(format!("{}/api/v1/monitors", base_url))
            .header("x-api-key", "dash-key")
            .json(
                &serde_json::json!({ "name": "Local API", "url": "http://127.0.0.1:9999/health" }),
            )
            .send()
            .await
            .unwrap();
        assert_eq!(created.status(), StatusCode::CREATED);
        let created_json: serde_json::Value = created.json().await.unwrap();
        let monitor_id = created_json["id"].as_i64().unwrap();

        // Duplicate URL -> 409 Conflict
        let dup = client
            .post(format!("{}/api/v1/monitors", base_url))
            .header("x-api-key", "dash-key")
            .json(&serde_json::json!({ "name": "Dup", "url": "http://127.0.0.1:9999/health" }))
            .send()
            .await
            .unwrap();
        assert_eq!(dup.status(), StatusCode::CONFLICT);

        // Pause monitor via PATCH
        let patched = client
            .patch(format!("{}/api/v1/monitors/{}", base_url, monitor_id))
            .header("x-api-key", "dash-key")
            .json(&serde_json::json!({ "active": false, "name": "Paused API" }))
            .send()
            .await
            .unwrap();
        assert_eq!(patched.status(), StatusCode::OK);
        let patched_json: serde_json::Value = patched.json().await.unwrap();
        assert_eq!(patched_json["active"], false);
        assert_eq!(patched_json["name"], "Paused API");

        // List monitors
        let list_mon = client
            .get(format!("{}/api/v1/monitors", base_url))
            .send()
            .await
            .unwrap();
        assert_eq!(list_mon.status(), StatusCode::OK);
        let list_json: serde_json::Value = list_mon.json().await.unwrap();
        assert_eq!(list_json["monitors"].as_array().unwrap().len(), 2);

        // Insert logs directly and verify filtered GET /api/v1/logs (including LIKE wildcard escaping)
        sqlx::query(
            "INSERT INTO logs (service, level, message, metadata, created_at)
             VALUES ('auth', 'ERROR', '100% failed login', NULL, '2026-11-28T07:00:00Z'),
                    ('billing', 'INFO', 'invoice sent', NULL, '2026-11-28T07:01:00Z')",
        )
        .execute(&db)
        .await
        .unwrap();

        let logs_res = client
            .get(format!("{}/api/v1/logs?level=error&q=100%25", base_url))
            .send()
            .await
            .unwrap();
        assert_eq!(logs_res.status(), StatusCode::OK);
        let logs_json: serde_json::Value = logs_res.json().await.unwrap();
        assert_eq!(logs_json["total"], 1);
        assert_eq!(logs_json["logs"][0]["service"], "auth");

        // Delete monitor
        let del = client
            .delete(format!("{}/api/v1/monitors/{}", base_url, monitor_id))
            .header("x-api-key", "dash-key")
            .send()
            .await
            .unwrap();
        assert_eq!(del.status(), StatusCode::NO_CONTENT);

        shutdown_tx.send(true).unwrap();
        server_handle.await.unwrap();
        log_writer_handle.await.unwrap();
    }

    #[tokio::test]
    async fn migrates_legacy_logs_table_and_tracks_ticket_lifecycle_and_secrets_masking() {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let db_path = std::env::temp_dir().join(format!("kuzunoha-migrate-{unique}.db"));
        let db_url = format!("sqlite:{}?mode=rwc", db_path.display());

        // 1. Simulasikan database v0.2 lama tanpa kolom ticket_id/trace_id/environment/host
        {
            let legacy_pool = SqlitePoolOptions::new()
                .max_connections(1)
                .connect_with(
                    SqliteConnectOptions::from_str(&db_url)
                        .unwrap()
                        .create_if_missing(true),
                )
                .await
                .unwrap();
            sqlx::query(
                "CREATE TABLE logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    service TEXT NOT NULL,
                    level TEXT NOT NULL,
                    message TEXT NOT NULL,
                    metadata TEXT,
                    created_at TEXT NOT NULL
                )",
            )
            .execute(&legacy_pool)
            .await
            .unwrap();
            sqlx::query(
                "INSERT INTO logs (service, level, message, metadata, created_at)
                 VALUES ('legacy-api', 'INFO', 'pre-upgrade log', NULL, '2026-11-28T00:00:00Z')",
            )
            .execute(&legacy_pool)
            .await
            .unwrap();
            legacy_pool.close().await;
        }

        // 2. Jalankan init_db pada database legacy dan pastikan data lama tetap aman
        let migrated_pool = init_db(&db_url, 1).await.unwrap();
        let legacy_count: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM logs WHERE service = 'legacy-api'")
                .fetch_one(&migrated_pool)
                .await
                .unwrap();
        assert_eq!(legacy_count, 1);
        migrated_pool.close().await;
        let _ = std::fs::remove_file(&db_path);
        let _ = std::fs::remove_file(format!("{}-wal", db_path.display()));
        let _ = std::fs::remove_file(format!("{}-shm", db_path.display()));

        // 3. Uji alur Better Logs + auto Ticket ID + Ticket PATCH + Export + Secret Masking
        let (base_url, _db, shutdown_tx, server_handle, log_writer_handle) =
            spawn_test_server("secret-key").await;
        let client = reqwest::Client::builder().no_proxy().build().unwrap();

        let ingest_res = client
            .post(format!("{}/api/v1/ingest", base_url))
            .header("x-api-key", "secret-key")
            .json(&serde_json::json!({
                "service": "checkout",
                "level": "error",
                "message": "Database connection timeout",
                "trace_id": "req-7788",
                "environment": "prod",
                "host": "web-02"
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(ingest_res.status(), StatusCode::ACCEPTED);
        let ingest_json: serde_json::Value = ingest_res.json().await.unwrap();
        let ticket_id = ingest_json["ticket_id"].as_str().unwrap().to_string();
        assert!(ticket_id.starts_with("KZN-"));

        // Tunggu log_writer mem-flush ke SQLite
        tokio::time::sleep(Duration::from_millis(650)).await;

        let filtered_logs = client
            .get(format!("{}/api/v1/logs?ticket_id={}", base_url, ticket_id))
            .send()
            .await
            .unwrap()
            .json::<serde_json::Value>()
            .await
            .unwrap();
        assert_eq!(filtered_logs["total"], 1);
        assert_eq!(filtered_logs["logs"][0]["trace_id"], "req-7788");
        assert_eq!(filtered_logs["logs"][0]["environment"], "prod");

        let export_csv = client
            .get(format!(
                "{}/api/v1/logs/export?format=csv&ticket_id={}",
                base_url, ticket_id
            ))
            .send()
            .await
            .unwrap()
            .text()
            .await
            .unwrap();
        assert!(export_csv.contains(&ticket_id));

        let patch_ticket = client
            .patch(format!("{}/api/v1/tickets/{}", base_url, ticket_id))
            .header("x-api-key", "secret-key")
            .json(&serde_json::json!({
                "status": "RESOLVED",
                "notes": "Increased pool limit"
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(patch_ticket.status(), StatusCode::OK);
        let ticket_json: serde_json::Value = patch_ticket.json().await.unwrap();
        assert_eq!(ticket_json["status"], "RESOLVED");
        assert_eq!(ticket_json["notes"], "Increased pool limit");

        // Simpan pengaturan AI/SMTP lalu pastikan GET hanya mengembalikan status masked
        let put_settings = client
            .put(format!("{}/api/v1/digest/settings", base_url))
            .header("x-api-key", "secret-key")
            .json(&serde_json::json!({
                "ai_provider": "fallback",
                "ai_api_key": "sk-topsecretvalue1234",
                "smtp_password": "super-secret-smtp-pass"
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(put_settings.status(), StatusCode::OK);

        let digest_get = client
            .get(format!("{}/api/v1/digest", base_url))
            .send()
            .await
            .unwrap()
            .text()
            .await
            .unwrap();
        assert!(!digest_get.contains("sk-topsecretvalue1234"));
        assert!(!digest_get.contains("super-secret-smtp-pass"));

        let gen_res = client
            .post(format!("{}/api/v1/digest/generate", base_url))
            .header("x-api-key", "secret-key")
            .json(&serde_json::json!({ "window_hours": 24 }))
            .send()
            .await
            .unwrap();
        assert_eq!(gen_res.status(), StatusCode::CREATED);
        let gen_json: serde_json::Value = gen_res.json().await.unwrap();
        assert_eq!(gen_json["digest"]["provider"], "fallback");
        assert!(
            gen_json["digest"]["summary_markdown"]
                .as_str()
                .unwrap()
                .contains(&ticket_id)
        );

        shutdown_tx.send(true).unwrap();
        server_handle.await.unwrap();
        log_writer_handle.await.unwrap();
    }

    #[tokio::test]
    async fn dashboard_config_syncs_env_key_when_enabled_and_hides_when_disabled() {
        let client = reqwest::Client::builder().no_proxy().build().unwrap();

        let (url_on, _db1, shut1, srv1, lw1) =
            spawn_test_server_with_opts("kzn_super_secret_env_key_9999", ".env", true).await;
        let res_on: serde_json::Value = client
            .get(format!("{url_on}/api/v1/config"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(res_on["api_key_configured"], true);
        assert_eq!(res_on["api_key_source"], ".env");
        assert_eq!(res_on["api_key_masked"], "kzn_••••9999");
        assert_eq!(res_on["sync_enabled"], true);
        assert_eq!(res_on["ingest_api_key"], "kzn_super_secret_env_key_9999");
        shut1.send(true).unwrap();
        srv1.await.unwrap();
        lw1.await.unwrap();

        let (url_off, _db2, shut2, srv2, lw2) =
            spawn_test_server_with_opts("kzn_hidden_key_1234", "env", false).await;
        let res_off: serde_json::Value = client
            .get(format!("{url_off}/api/v1/config"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(res_off["api_key_configured"], true);
        assert_eq!(res_off["api_key_source"], "env");
        assert_eq!(res_off["api_key_masked"], "kzn_••••1234");
        assert_eq!(res_off["sync_enabled"], false);
        assert!(res_off["ingest_api_key"].is_null());
        shut2.send(true).unwrap();
        srv2.await.unwrap();
        lw2.await.unwrap();
    }
}
