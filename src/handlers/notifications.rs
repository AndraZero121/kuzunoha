use crate::{
    handlers::{dashboard::json_error, ingest::ApiKeyAuth},
    models::{
        CreateNotificationChannelPayload, NotificationChannelRow, NotificationChannelView,
        NotificationDeliveryRecord, SendManualNotificationPayload,
        UpdateNotificationChannelPayload,
    },
    state::AppState,
    workers::{
        notifier::{
            COLOR_ERROR, COLOR_INFO, COLOR_WARN, EmbedField, mask_webhook_url,
            send_discord_notification, validate_discord_webhook_url,
        },
        uptime_poller::build_http_client,
    },
};
use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use chrono::Utc;
use serde::Serialize;
use std::env;
use tracing::error;

#[derive(Debug, Serialize)]
pub struct NotificationsResponse {
    pub channels: Vec<NotificationChannelView>,
    pub deliveries: Vec<NotificationDeliveryRecord>,
    pub has_env_webhook: bool,
}

fn to_channel_view(row: NotificationChannelRow) -> NotificationChannelView {
    NotificationChannelView {
        id: row.id,
        name: row.name,
        kind: row.kind,
        webhook_masked: mask_webhook_url(&row.target_config),
        enabled: row.enabled,
        notify_down: row.notify_down,
        notify_recovery: row.notify_recovery,
        notify_ssl: row.notify_ssl,
        notify_error_logs: row.notify_error_logs,
        cooldown_secs: row.cooldown_secs,
        created_at: row.created_at,
    }
}

pub async fn list_notifications(State(state): State<AppState>) -> Response {
    let rows = match sqlx::query_as::<_, NotificationChannelRow>(
        "SELECT id, name, kind, target_config, enabled, notify_down, notify_recovery, notify_ssl, notify_error_logs, cooldown_secs, created_at
         FROM notification_channels ORDER BY id ASC",
    )
    .fetch_all(&state.db)
    .await
    {
        Ok(rows) => rows,
        Err(err) => {
            error!("Gagal memuat notification_channels: {:?}", err);
            return json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Gagal memuat konfigurasi notifikasi",
            );
        }
    };

    let deliveries = sqlx::query_as::<_, NotificationDeliveryRecord>(
        "SELECT id, channel_id, channel_name, event_type, summary, status, response_code, error_message, delivered_at
         FROM notification_deliveries
         ORDER BY id DESC LIMIT 50",
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let has_env_webhook = env::var("DISCORD_WEBHOOK_URL")
        .map(|v| !v.trim().is_empty())
        .unwrap_or(false);

    Json(NotificationsResponse {
        channels: rows.into_iter().map(to_channel_view).collect(),
        deliveries,
        has_env_webhook,
    })
    .into_response()
}

pub async fn create_channel(
    _auth: ApiKeyAuth,
    State(state): State<AppState>,
    Json(payload): Json<CreateNotificationChannelPayload>,
) -> Response {
    let name = payload.name.trim().to_string();
    if name.is_empty() {
        return json_error(StatusCode::BAD_REQUEST, "Nama channel tidak boleh kosong");
    }

    let webhook_url = match validate_discord_webhook_url(&payload.webhook_url) {
        Ok(u) => u,
        Err(msg) => return json_error(StatusCode::BAD_REQUEST, msg),
    };

    let enabled = payload.enabled.unwrap_or(true);
    let notify_down = payload.notify_down.unwrap_or(true);
    let notify_recovery = payload.notify_recovery.unwrap_or(true);
    let notify_ssl = payload.notify_ssl.unwrap_or(true);
    let notify_error_logs = payload.notify_error_logs.unwrap_or(true);
    let cooldown_secs = payload.cooldown_secs.unwrap_or(300).clamp(0, 86_400);
    let now = Utc::now().to_rfc3339();

    match sqlx::query_as::<_, NotificationChannelRow>(
        "INSERT INTO notification_channels
         (name, kind, target_config, enabled, notify_down, notify_recovery, notify_ssl, notify_error_logs, cooldown_secs, created_at)
         VALUES (?, 'discord', ?, ?, ?, ?, ?, ?, ?, ?)
         RETURNING id, name, kind, target_config, enabled, notify_down, notify_recovery, notify_ssl, notify_error_logs, cooldown_secs, created_at",
    )
    .bind(&name)
    .bind(&webhook_url)
    .bind(enabled)
    .bind(notify_down)
    .bind(notify_recovery)
    .bind(notify_ssl)
    .bind(notify_error_logs)
    .bind(cooldown_secs)
    .bind(&now)
    .fetch_one(&state.db)
    .await
    {
        Ok(row) => (StatusCode::CREATED, Json(to_channel_view(row))).into_response(),
        Err(err) => {
            error!("Gagal menambah channel notifikasi: {:?}", err);
            json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Gagal menyimpan channel notifikasi",
            )
        }
    }
}

pub async fn update_channel(
    _auth: ApiKeyAuth,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(payload): Json<UpdateNotificationChannelPayload>,
) -> Response {
    let existing = match sqlx::query_as::<_, NotificationChannelRow>(
        "SELECT id, name, kind, target_config, enabled, notify_down, notify_recovery, notify_ssl, notify_error_logs, cooldown_secs, created_at
         FROM notification_channels WHERE id = ?",
    )
    .bind(id)
    .fetch_optional(&state.db)
    .await
    {
        Ok(Some(row)) => row,
        Ok(None) => return json_error(StatusCode::NOT_FOUND, "Channel notifikasi tidak ditemukan"),
        Err(err) => {
            error!("Gagal membaca channel {}: {:?}", id, err);
            return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Gagal membaca channel");
        }
    };

    let name = payload
        .name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or(existing.name);

    let webhook_url = match payload
        .webhook_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(raw) => match validate_discord_webhook_url(raw) {
            Ok(u) => u,
            Err(msg) => return json_error(StatusCode::BAD_REQUEST, msg),
        },
        None => existing.target_config,
    };

    let enabled = payload.enabled.unwrap_or(existing.enabled);
    let notify_down = payload.notify_down.unwrap_or(existing.notify_down);
    let notify_recovery = payload.notify_recovery.unwrap_or(existing.notify_recovery);
    let notify_ssl = payload.notify_ssl.unwrap_or(existing.notify_ssl);
    let notify_error_logs = payload
        .notify_error_logs
        .unwrap_or(existing.notify_error_logs);
    let cooldown_secs = payload
        .cooldown_secs
        .unwrap_or(existing.cooldown_secs)
        .clamp(0, 86_400);

    match sqlx::query_as::<_, NotificationChannelRow>(
        "UPDATE notification_channels
         SET name = ?, target_config = ?, enabled = ?, notify_down = ?, notify_recovery = ?, notify_ssl = ?, notify_error_logs = ?, cooldown_secs = ?
         WHERE id = ?
         RETURNING id, name, kind, target_config, enabled, notify_down, notify_recovery, notify_ssl, notify_error_logs, cooldown_secs, created_at",
    )
    .bind(&name)
    .bind(&webhook_url)
    .bind(enabled)
    .bind(notify_down)
    .bind(notify_recovery)
    .bind(notify_ssl)
    .bind(notify_error_logs)
    .bind(cooldown_secs)
    .bind(id)
    .fetch_one(&state.db)
    .await
    {
        Ok(row) => (StatusCode::OK, Json(to_channel_view(row))).into_response(),
        Err(err) => {
            error!("Gagal memperbarui channel {}: {:?}", id, err);
            json_error(StatusCode::INTERNAL_SERVER_ERROR, "Gagal memperbarui channel")
        }
    }
}

pub async fn delete_channel(
    _auth: ApiKeyAuth,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> Response {
    match sqlx::query("DELETE FROM notification_channels WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await
    {
        Ok(res) if res.rows_affected() == 0 => {
            json_error(StatusCode::NOT_FOUND, "Channel notifikasi tidak ditemukan")
        }
        Ok(_) => StatusCode::NO_CONTENT.into_response(),
        Err(err) => {
            error!("Gagal menghapus channel {}: {:?}", id, err);
            json_error(StatusCode::INTERNAL_SERVER_ERROR, "Gagal menghapus channel")
        }
    }
}

pub async fn test_channel(
    _auth: ApiKeyAuth,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> Response {
    let channel = match sqlx::query_as::<_, NotificationChannelRow>(
        "SELECT id, name, kind, target_config, enabled, notify_down, notify_recovery, notify_ssl, notify_error_logs, cooldown_secs, created_at
         FROM notification_channels WHERE id = ?",
    )
    .bind(id)
    .fetch_optional(&state.db)
    .await
    {
        Ok(Some(row)) => row,
        Ok(None) => return json_error(StatusCode::NOT_FOUND, "Channel notifikasi tidak ditemukan"),
        Err(err) => {
            error!("Gagal membaca channel {}: {:?}", id, err);
            return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Gagal membaca channel");
        }
    };

    let client = build_http_client();
    let res = send_discord_notification(
        &state.db,
        &client,
        &channel.target_config,
        Some(channel.id),
        &channel.name,
        "TEST",
        &format!("Test Discord notification ke {}", channel.name),
        "Kuzunoha Test Notification",
        "Koneksi Discord Webhook aktif dan siap mengirim alert insiden serta uptime.",
        COLOR_INFO,
        vec![EmbedField {
            name: "Channel".into(),
            value: channel.name.clone(),
            inline: true,
        }],
    )
    .await;

    match res {
        Ok(()) => (StatusCode::OK, Json(serde_json::json!({ "ok": true }))).into_response(),
        Err(err) => json_error(StatusCode::BAD_GATEWAY, format!("Webhook gagal: {err}")),
    }
}

pub async fn send_manual_notification(
    _auth: ApiKeyAuth,
    State(state): State<AppState>,
    Json(payload): Json<SendManualNotificationPayload>,
) -> Response {
    let title = payload.title.trim();
    let message = payload.message.trim();
    if title.is_empty() || message.is_empty() {
        return json_error(
            StatusCode::BAD_REQUEST,
            "Judul dan pesan notifikasi wajib diisi",
        );
    }

    let targets: Vec<NotificationChannelRow> = if let Some(cid) = payload.channel_id {
        match sqlx::query_as::<_, NotificationChannelRow>(
            "SELECT id, name, kind, target_config, enabled, notify_down, notify_recovery, notify_ssl, notify_error_logs, cooldown_secs, created_at
             FROM notification_channels WHERE id = ?",
        )
        .bind(cid)
        .fetch_optional(&state.db)
        .await
        {
            Ok(Some(row)) => vec![row],
            Ok(None) => return json_error(StatusCode::NOT_FOUND, "Channel target tidak ditemukan"),
            Err(err) => {
                error!("Gagal membaca channel target {}: {:?}", cid, err);
                return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Gagal membaca channel");
            }
        }
    } else {
        sqlx::query_as::<_, NotificationChannelRow>(
            "SELECT id, name, kind, target_config, enabled, notify_down, notify_recovery, notify_ssl, notify_error_logs, cooldown_secs, created_at
             FROM notification_channels WHERE kind = 'discord' AND enabled = 1 ORDER BY id ASC",
        )
        .fetch_all(&state.db)
        .await
        .unwrap_or_default()
    };

    let mut env_targets: Vec<(Option<i64>, String, String)> = targets
        .into_iter()
        .map(|c| (Some(c.id), c.name, c.target_config))
        .collect();

    if env_targets.is_empty()
        && payload.channel_id.is_none()
        && let Ok(env_url) = env::var("DISCORD_WEBHOOK_URL")
        && !env_url.trim().is_empty()
    {
        env_targets.push((
            None,
            "Env Discord Webhook".into(),
            env_url.trim().to_string(),
        ));
    }

    if env_targets.is_empty() {
        return json_error(
            StatusCode::BAD_REQUEST,
            "Belum ada Discord Webhook channel aktif atau DISCORD_WEBHOOK_URL di .env",
        );
    }

    let sev = payload
        .severity
        .as_deref()
        .unwrap_or("INFO")
        .trim()
        .to_uppercase();
    let color = match sev.as_str() {
        "ERROR" | "FATAL" => COLOR_ERROR,
        "WARN" | "WARNING" => COLOR_WARN,
        _ => COLOR_INFO,
    };

    let mut fields = vec![EmbedField {
        name: "Severity".into(),
        value: format!("`{sev}`"),
        inline: true,
    }];
    if let Some(tid) = payload
        .ticket_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        fields.push(EmbedField {
            name: "Ticket ID".into(),
            value: format!("`{tid}`"),
            inline: true,
        });
    }

    let client = build_http_client();
    let mut sent = 0usize;
    let mut errors = Vec::new();

    for (cid, cname, url) in env_targets {
        match send_discord_notification(
            &state.db,
            &client,
            &url,
            cid,
            &cname,
            "MANUAL",
            &format!("[MANUAL] {title}"),
            title,
            message,
            color,
            fields.clone(),
        )
        .await
        {
            Ok(()) => sent += 1,
            Err(e) => errors.push(format!("{cname}: {e}")),
        }
    }

    if sent == 0 {
        return json_error(
            StatusCode::BAD_GATEWAY,
            format!("Seluruh pengiriman notifikasi gagal: {}", errors.join("; ")),
        );
    }

    (
        StatusCode::OK,
        Json(serde_json::json!({
            "sent": sent,
            "errors": errors,
        })),
    )
        .into_response()
}
