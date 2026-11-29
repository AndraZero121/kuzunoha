use crate::models::TelemetryEvent;
use chrono::{DateTime, Utc};
use reqwest::Client;
use serde::Serialize;
use sqlx::{FromRow, SqlitePool};
use std::{collections::HashMap, env};
use tokio::sync::{broadcast, watch};
use tracing::{error, info, warn};
use url::Url;

pub const COLOR_ERROR: u32 = 0xEF4444;
pub const COLOR_WARN: u32 = 0xF59E0B;
pub const COLOR_SUCCESS: u32 = 0x10B981;
pub const COLOR_INFO: u32 = 0x3B82F6;

#[derive(Debug, Clone, Serialize)]
pub struct EmbedField {
    pub name: String,
    pub value: String,
    pub inline: bool,
}

#[derive(Debug, Clone, FromRow)]
struct ActiveDiscordChannel {
    id: i64,
    name: String,
    target_config: String,
    notify_down: bool,
    notify_recovery: bool,
    notify_ssl: bool,
    notify_error_logs: bool,
    cooldown_secs: i64,
}

/// Mask a Discord webhook token so `GET` responses never expose raw secrets.
pub fn mask_webhook_url(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if let Some(pos) = trimmed.rfind('/') {
        let token = &trimmed[pos + 1..];
        let suffix: String = token
            .chars()
            .rev()
            .take(6)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect();
        return format!("{}••••{}", &trimmed[..=pos], suffix);
    }
    "••••".to_string()
}

/// Validate Discord webhook URLs cleanly before saving or sending.
pub fn validate_discord_webhook_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    let parsed =
        Url::parse(trimmed).map_err(|_| "Format Discord Webhook URL tidak valid".to_string())?;
    let host = parsed.host_str().unwrap_or("");
    let is_discord = host.eq_ignore_ascii_case("discord.com")
        || host.eq_ignore_ascii_case("discordapp.com")
        || host.eq_ignore_ascii_case("ptb.discord.com")
        || host.eq_ignore_ascii_case("canary.discord.com");

    let is_test_loopback = cfg!(test) && (host == "127.0.0.1" || host == "localhost");

    if is_test_loopback {
        return Ok(parsed.to_string());
    }

    if !parsed.scheme().eq_ignore_ascii_case("https") {
        return Err("Discord Webhook URL harus menggunakan HTTPS".to_string());
    }
    if !is_discord || !parsed.path().starts_with("/api/webhooks/") {
        return Err(
            "URL harus berupa Discord Webhook valid (`https://discord.com/api/webhooks/...`)"
                .to_string(),
        );
    }

    Ok(parsed.to_string())
}

fn truncate_discord_text(input: &str, max_chars: usize) -> String {
    let mut chars = input.trim().chars();
    let head: String = chars.by_ref().take(max_chars).collect();
    if chars.next().is_some() {
        format!("{head}...")
    } else {
        head
    }
}

#[allow(clippy::too_many_arguments)]
pub async fn send_discord_notification(
    pool: &SqlitePool,
    client: &Client,
    webhook_url: &str,
    channel_id: Option<i64>,
    channel_name: &str,
    event_type: &str,
    summary: &str,
    title: &str,
    description: &str,
    color: u32,
    fields: Vec<EmbedField>,
) -> Result<(), String> {
    let payload = serde_json::json!({
        "username": "Kuzunoha Telemetry",
        "embeds": [
            {
                "title": truncate_discord_text(title, 240),
                "description": truncate_discord_text(description, 1900),
                "color": color,
                "fields": fields,
                "timestamp": Utc::now().to_rfc3339(),
                "footer": {
                    "text": format!("Kuzunoha v{}", env!("CARGO_PKG_VERSION"))
                }
            }
        ]
    });

    let (status_str, code_opt, err_opt) = match client.post(webhook_url).json(&payload).send().await
    {
        Ok(resp) => {
            let code = i64::from(resp.status().as_u16());
            if resp.status().is_success() {
                ("SENT".to_string(), Some(code), None)
            } else {
                let body = resp.text().await.unwrap_or_default();
                (
                    "FAILED".to_string(),
                    Some(code),
                    Some(truncate_discord_text(&format!("HTTP {code}: {body}"), 400)),
                )
            }
        }
        Err(err) => (
            "FAILED".to_string(),
            None,
            Some(truncate_discord_text(&err.to_string(), 400)),
        ),
    };

    if let Err(db_err) = sqlx::query(
        "INSERT INTO notification_deliveries
         (channel_id, channel_name, event_type, summary, status, response_code, error_message, delivered_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(channel_id)
    .bind(channel_name)
    .bind(event_type)
    .bind(truncate_discord_text(summary, 280))
    .bind(&status_str)
    .bind(code_opt)
    .bind(&err_opt)
    .bind(Utc::now().to_rfc3339())
    .execute(pool)
    .await
    {
        error!("Gagal mencatat delivery notifikasi ke SQLite: {:?}", db_err);
    }

    if let Some(err) = err_opt {
        Err(err)
    } else {
        Ok(())
    }
}

async fn load_active_discord_channels(pool: &SqlitePool) -> Vec<ActiveDiscordChannel> {
    let mut channels = sqlx::query_as::<_, ActiveDiscordChannel>(
        "SELECT id, name, target_config, notify_down, notify_recovery, notify_ssl, notify_error_logs, cooldown_secs
         FROM notification_channels
         WHERE kind = 'discord' AND enabled = 1
         ORDER BY id ASC",
    )
    .fetch_all(pool)
    .await
    .unwrap_or_else(|err| {
        warn!("Gagal membaca notification_channels: {:?}", err);
        Vec::new()
    });

    if channels.is_empty()
        && let Ok(env_url) = env::var("DISCORD_WEBHOOK_URL")
    {
        let trimmed = env_url.trim().to_string();
        if !trimmed.is_empty() {
            channels.push(ActiveDiscordChannel {
                id: 0,
                name: "Env Discord Webhook".to_string(),
                target_config: trimmed,
                notify_down: true,
                notify_recovery: true,
                notify_ssl: true,
                notify_error_logs: true,
                cooldown_secs: 300,
            });
        }
    }

    channels
}

async fn seed_initial_monitor_states(pool: &SqlitePool) -> HashMap<i64, bool> {
    let rows: Vec<(i64, bool)> = sqlx::query_as(
        "SELECT monitor_id, is_up
         FROM uptime_checks u1
         WHERE id = (SELECT MAX(u2.id) FROM uptime_checks u2 WHERE u2.monitor_id = u1.monitor_id)",
    )
    .fetch_all(pool)
    .await
    .unwrap_or_default();

    rows.into_iter().collect()
}

pub async fn run_notifier(
    pool: SqlitePool,
    mut live_rx: broadcast::Receiver<TelemetryEvent>,
    mut shutdown_rx: watch::Receiver<bool>,
) {
    let client = crate::workers::uptime_poller::build_http_client();
    let mut last_up_by_monitor = seed_initial_monitor_states(&pool).await;
    let mut last_cooldown: HashMap<String, DateTime<Utc>> = HashMap::new();

    info!("Discord notification worker aktif");

    loop {
        tokio::select! {
            _ = wait_for_shutdown(&mut shutdown_rx) => {
                info!("Notification worker berhenti dengan aman");
                break;
            }
            recv_res = live_rx.recv() => {
                match recv_res {
                    Ok(event) => {
                        handle_telemetry_event(
                            &pool,
                            &client,
                            &event,
                            &mut last_up_by_monitor,
                            &mut last_cooldown,
                        ).await;
                    }
                    Err(broadcast::error::RecvError::Lagged(skipped)) => {
                        warn!("Notifier tertinggal {} telemetry event", skipped);
                    }
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            }
        }
    }
}

async fn wait_for_shutdown(rx: &mut watch::Receiver<bool>) {
    if *rx.borrow() {
        return;
    }
    while rx.changed().await.is_ok() {
        if *rx.borrow() {
            return;
        }
    }
}

fn within_cooldown(
    cooldown_map: &HashMap<String, DateTime<Utc>>,
    key: &str,
    cooldown_secs: i64,
    now: DateTime<Utc>,
) -> bool {
    if cooldown_secs <= 0 {
        return false;
    }
    cooldown_map
        .get(key)
        .is_some_and(|prev| now.signed_duration_since(*prev).num_seconds() < cooldown_secs)
}

pub async fn handle_telemetry_event(
    pool: &SqlitePool,
    client: &Client,
    event: &TelemetryEvent,
    last_up_by_monitor: &mut HashMap<i64, bool>,
    last_cooldown: &mut HashMap<String, DateTime<Utc>>,
) {
    let now = Utc::now();
    let channels = load_active_discord_channels(pool).await;
    if channels.is_empty() {
        if let TelemetryEvent::Uptime {
            monitor_id, is_up, ..
        } = event
        {
            last_up_by_monitor.insert(*monitor_id, *is_up);
        }
        return;
    }

    match event {
        TelemetryEvent::Uptime {
            monitor_id,
            name,
            target,
            is_up,
            status,
            latency_ms,
            ssl_days_remaining,
            error,
            ..
        } => {
            let prev_up = last_up_by_monitor.insert(*monitor_id, *is_up);
            let is_recovery = prev_up == Some(false) && *is_up;

            for ch in &channels {
                let db_ch_id = (ch.id > 0).then_some(ch.id);

                if !*is_up && ch.notify_down {
                    let key = format!("ch:{}:down:{}", ch.id, monitor_id);
                    if !within_cooldown(last_cooldown, &key, ch.cooldown_secs, now) {
                        last_cooldown.insert(key, now);
                        let reason = error
                            .clone()
                            .unwrap_or_else(|| format!("HTTP status {status}"));
                        let fields = vec![
                            EmbedField {
                                name: "Target".into(),
                                value: format!("`{target}`"),
                                inline: true,
                            },
                            EmbedField {
                                name: "Status".into(),
                                value: format!("HTTP {status} ({latency_ms}ms)"),
                                inline: true,
                            },
                        ];
                        let _ = send_discord_notification(
                            pool,
                            client,
                            &ch.target_config,
                            db_ch_id,
                            &ch.name,
                            "UPTIME_DOWN",
                            &format!("Monitor DOWN: {name} ({reason})"),
                            &format!("Monitor Down: {name}"),
                            &reason,
                            COLOR_ERROR,
                            fields,
                        )
                        .await;
                    }
                } else if is_recovery && ch.notify_recovery {
                    // Reset downtime cooldown cleanly on recovery
                    last_cooldown.remove(&format!("ch:{}:down:{}", ch.id, monitor_id));
                    let fields = vec![
                        EmbedField {
                            name: "Target".into(),
                            value: format!("`{target}`"),
                            inline: true,
                        },
                        EmbedField {
                            name: "Response".into(),
                            value: format!("HTTP {status} · {latency_ms}ms"),
                            inline: true,
                        },
                    ];
                    let _ = send_discord_notification(
                        pool,
                        client,
                        &ch.target_config,
                        db_ch_id,
                        &ch.name,
                        "UPTIME_RECOVERY",
                        &format!("Monitor Pulih: {name} (HTTP {status})"),
                        &format!("Monitor Recovered: {name}"),
                        "Endpoint kembali merespons dengan status sehat.",
                        COLOR_SUCCESS,
                        fields,
                    )
                    .await;
                }

                if ch.notify_ssl
                    && let Some(days) = ssl_days_remaining
                    && *days <= 14
                {
                    let key = format!("ch:{}:ssl:{}", ch.id, monitor_id);
                    // Peringatan SSL dikirim maksimal 1x per 24 jam
                    if !within_cooldown(last_cooldown, &key, 86_400, now) {
                        last_cooldown.insert(key, now);
                        let desc = if *days < 0 {
                            format!(
                                "Sertifikat TLS telah kedaluwarsa {} hari yang lalu!",
                                days.abs()
                            )
                        } else {
                            format!("Sertifikat TLS akan kedaluwarsa dalam {days} hari.")
                        };
                        let fields = vec![EmbedField {
                            name: "Endpoint".into(),
                            value: format!("`{target}`"),
                            inline: false,
                        }];
                        let _ = send_discord_notification(
                            pool,
                            client,
                            &ch.target_config,
                            db_ch_id,
                            &ch.name,
                            "SSL_EXPIRING",
                            &format!("SSL Alert: {name} ({days}d)"),
                            &format!("SSL Warning: {name}"),
                            &desc,
                            COLOR_WARN,
                            fields,
                        )
                        .await;
                    }
                }
            }
        }
        TelemetryEvent::Log(log) => {
            if log.level != "ERROR" && log.level != "FATAL" {
                return;
            }

            for ch in &channels {
                if !ch.notify_error_logs {
                    continue;
                }
                let db_ch_id = (ch.id > 0).then_some(ch.id);
                let key = format!("ch:{}:log:{}:{}", ch.id, log.service, log.level);
                if within_cooldown(last_cooldown, &key, ch.cooldown_secs, now) {
                    continue;
                }
                last_cooldown.insert(key, now);

                let mut fields = vec![
                    EmbedField {
                        name: "Service".into(),
                        value: format!("`{}`", log.service),
                        inline: true,
                    },
                    EmbedField {
                        name: "Severity".into(),
                        value: format!("`{}`", log.level),
                        inline: true,
                    },
                ];
                if let Some(tid) = &log.ticket_id {
                    fields.push(EmbedField {
                        name: "Ticket ID".into(),
                        value: format!("`{tid}`"),
                        inline: true,
                    });
                }
                if let Some(env_name) = &log.environment {
                    fields.push(EmbedField {
                        name: "Environment".into(),
                        value: format!("`{env_name}`"),
                        inline: true,
                    });
                }

                let _ = send_discord_notification(
                    pool,
                    client,
                    &ch.target_config,
                    db_ch_id,
                    &ch.name,
                    "LOG_ALERT",
                    &format!(
                        "[{}] {}{}",
                        log.service,
                        log.level,
                        log.ticket_id
                            .as_deref()
                            .map(|t| format!(" ({t})"))
                            .unwrap_or_default()
                    ),
                    &format!("{} Alert · {}", log.level, log.service),
                    &log.message,
                    COLOR_ERROR,
                    fields,
                )
                .await;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::StoredLog;
    use axum::{Json, Router, routing::post};
    use sqlx::sqlite::SqlitePoolOptions;
    use std::sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    };
    use tokio::net::TcpListener;

    #[test]
    fn masks_webhook_urls_without_leaking_token() {
        let masked =
            mask_webhook_url("https://discord.com/api/webhooks/123456789/SuperSecretTokenXYZ123");
        assert!(masked.ends_with("XYZ123"));
        assert!(!masked.contains("SuperSecret"));
        assert!(masked.contains("••••"));
    }

    #[test]
    fn validates_discord_webhook_domains() {
        assert!(validate_discord_webhook_url("https://discord.com/api/webhooks/123/abc").is_ok());
        assert!(validate_discord_webhook_url("http://discord.com/api/webhooks/123/abc").is_err());
        assert!(validate_discord_webhook_url("https://evil.example.com/hook").is_err());
    }

    #[tokio::test]
    async fn notifier_sends_discord_webhook_and_respects_cooldown() {
        let hits = Arc::new(AtomicUsize::new(0));
        let hits_clone = Arc::clone(&hits);

        let app = Router::new().route(
            "/hook",
            post(move |Json(_body): Json<serde_json::Value>| {
                let c = Arc::clone(&hits_clone);
                async move {
                    c.fetch_add(1, Ordering::SeqCst);
                    axum::http::StatusCode::NO_CONTENT
                }
            }),
        );
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, app).await.unwrap();
        });

        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();

        sqlx::query(
            "CREATE TABLE notification_channels (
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
        .execute(&pool)
        .await
        .unwrap();

        sqlx::query(
            "CREATE TABLE notification_deliveries (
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
        .execute(&pool)
        .await
        .unwrap();

        sqlx::query(
            "INSERT INTO notification_channels
             (name, kind, target_config, enabled, notify_down, notify_recovery, notify_ssl, notify_error_logs, cooldown_secs, created_at)
             VALUES ('Ops Discord', 'discord', ?, 1, 1, 1, 1, 1, 300, '2026-11-29T00:00:00Z')",
        )
        .bind(format!("http://{addr}/hook"))
        .execute(&pool)
        .await
        .unwrap();

        let client = Client::builder().no_proxy().build().unwrap();
        let mut up_map = HashMap::new();
        let mut cooldowns = HashMap::new();

        let log_evt = TelemetryEvent::Log(StoredLog {
            service: "checkout".into(),
            level: "ERROR".into(),
            message: "Redis timeout".into(),
            metadata: None,
            ticket_id: Some("KZN-20261129-112233".into()),
            trace_id: None,
            environment: Some("prod".into()),
            host: None,
            timestamp: Utc::now(),
        });

        handle_telemetry_event(&pool, &client, &log_evt, &mut up_map, &mut cooldowns).await;
        handle_telemetry_event(&pool, &client, &log_evt, &mut up_map, &mut cooldowns).await;

        assert_eq!(hits.load(Ordering::SeqCst), 1);

        let deliveries: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM notification_deliveries WHERE status = 'SENT'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(deliveries, 1);
    }
}
