use crate::{
    handlers::{dashboard::json_error, ingest::ApiKeyAuth},
    models::{
        DigestRecord, DigestSettingsView, GenerateDigestPayload, UpdateDigestSettingsPayload,
    },
    services::{
        ai::{generate_ai_digest, load_settings, update_settings},
        mailer::{is_smtp_configured, send_digest_email},
    },
    state::AppState,
    workers::{
        notifier::{COLOR_INFO, EmbedField, send_discord_notification},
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
use serde::{Deserialize, Serialize};
use tracing::error;

#[derive(Debug, Serialize)]
pub struct DigestOverviewResponse {
    pub settings: DigestSettingsView,
    pub smtp_configured: bool,
    pub digests: Vec<DigestRecord>,
}

#[derive(Debug, Deserialize)]
pub struct SendDigestEmailPayload {
    #[serde(default)]
    pub to: Option<String>,
}

pub async fn get_digest_overview(State(state): State<AppState>) -> Response {
    let settings = load_settings(&state.db).await;
    let digests = sqlx::query_as::<_, DigestRecord>(
        "SELECT id, window_hours, provider, model, title, summary_markdown, summary_html, emailed_to, status, error_message, created_at
         FROM ai_digests ORDER BY id DESC LIMIT 20",
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    Json(DigestOverviewResponse {
        smtp_configured: is_smtp_configured(&settings),
        settings: settings.to_view(),
        digests,
    })
    .into_response()
}

pub async fn save_digest_settings(
    _auth: ApiKeyAuth,
    State(state): State<AppState>,
    Json(payload): Json<UpdateDigestSettingsPayload>,
) -> Response {
    match update_settings(&state.db, payload).await {
        Ok(resolved) => (
            StatusCode::OK,
            Json(serde_json::json!({
                "settings": resolved.to_view(),
                "smtp_configured": is_smtp_configured(&resolved),
            })),
        )
            .into_response(),
        Err(msg) => json_error(StatusCode::BAD_REQUEST, msg),
    }
}

async fn dispatch_digest_to_discord(
    pool: &sqlx::SqlitePool,
    digest: &DigestRecord,
) -> Result<usize, String> {
    let channels: Vec<(i64, String, String)> = sqlx::query_as(
        "SELECT id, name, target_config FROM notification_channels WHERE kind = 'discord' AND enabled = 1",
    )
    .fetch_all(pool)
    .await
    .unwrap_or_default();

    let mut targets: Vec<(Option<i64>, String, String)> = channels
        .into_iter()
        .map(|(id, name, url)| (Some(id), name, url))
        .collect();

    if targets.is_empty()
        && let Ok(env_url) = std::env::var("DISCORD_WEBHOOK_URL")
        && !env_url.trim().is_empty()
    {
        targets.push((
            None,
            "Env Discord Webhook".into(),
            env_url.trim().to_string(),
        ));
    }

    if targets.is_empty() {
        return Err("Belum ada Discord Webhook channel aktif".into());
    }

    let client = build_http_client();
    let mut sent = 0usize;
    let mut last_err = String::new();
    for (cid, cname, url) in targets {
        match send_discord_notification(
            pool,
            &client,
            &url,
            cid,
            &cname,
            "AI_DIGEST",
            &digest.title,
            &digest.title,
            &digest.summary_markdown,
            COLOR_INFO,
            vec![
                EmbedField {
                    name: "Provider".into(),
                    value: format!("`{}` (`{}`)", digest.provider, digest.model),
                    inline: true,
                },
                EmbedField {
                    name: "Window".into(),
                    value: format!("{}h", digest.window_hours),
                    inline: true,
                },
            ],
        )
        .await
        {
            Ok(()) => sent += 1,
            Err(e) => last_err = e,
        }
    }

    if sent == 0 { Err(last_err) } else { Ok(sent) }
}

pub async fn generate_digest(
    _auth: ApiKeyAuth,
    State(state): State<AppState>,
    Json(payload): Json<GenerateDigestPayload>,
) -> Response {
    let settings = load_settings(&state.db).await;
    let window_hours = payload.window_hours.unwrap_or(24).clamp(1, 168);

    let generated = match generate_ai_digest(&state.db, &settings, window_hours).await {
        Ok(d) => d,
        Err(msg) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, msg),
    };

    let mut emailed_to: Option<String> = None;
    let mut status = "GENERATED".to_string();
    let mut note_or_err = generated.note.clone();

    if payload.send_email == Some(true) {
        match send_digest_email(
            &settings,
            &generated.title,
            &generated.summary_markdown,
            &generated.summary_html,
            None,
        )
        .await
        {
            Ok(to) => {
                emailed_to = Some(to);
                status = "EMAILED".to_string();
            }
            Err(err) => {
                status = "EMAIL_FAILED".to_string();
                note_or_err = Some(err);
            }
        }
    }

    let now = Utc::now().to_rfc3339();
    let saved = match sqlx::query_as::<_, DigestRecord>(
        "INSERT INTO ai_digests
         (window_hours, provider, model, title, summary_markdown, summary_html, emailed_to, status, error_message, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         RETURNING id, window_hours, provider, model, title, summary_markdown, summary_html, emailed_to, status, error_message, created_at",
    )
    .bind(window_hours)
    .bind(&generated.provider_used)
    .bind(&generated.model_used)
    .bind(&generated.title)
    .bind(&generated.summary_markdown)
    .bind(&generated.summary_html)
    .bind(&emailed_to)
    .bind(&status)
    .bind(&note_or_err)
    .bind(&now)
    .fetch_one(&state.db)
    .await
    {
        Ok(row) => row,
        Err(err) => {
            error!("Gagal menyimpan AI digest: {:?}", err);
            return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Gagal menyimpan resume AI");
        }
    };

    if payload.send_discord == Some(true) {
        let _ = dispatch_digest_to_discord(&state.db, &saved).await;
    }

    (
        StatusCode::CREATED,
        Json(serde_json::json!({
            "digest": saved,
            "note": note_or_err,
        })),
    )
        .into_response()
}

pub async fn email_saved_digest(
    _auth: ApiKeyAuth,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(payload): Json<SendDigestEmailPayload>,
) -> Response {
    let digest = match sqlx::query_as::<_, DigestRecord>(
        "SELECT id, window_hours, provider, model, title, summary_markdown, summary_html, emailed_to, status, error_message, created_at
         FROM ai_digests WHERE id = ?",
    )
    .bind(id)
    .fetch_optional(&state.db)
    .await
    {
        Ok(Some(row)) => row,
        Ok(None) => return json_error(StatusCode::NOT_FOUND, "Resume tidak ditemukan"),
        Err(err) => {
            error!("Gagal memuat digest {}: {:?}", id, err);
            return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Gagal memuat resume");
        }
    };

    let settings = load_settings(&state.db).await;
    match send_digest_email(
        &settings,
        &digest.title,
        &digest.summary_markdown,
        &digest.summary_html,
        payload.to.as_deref(),
    )
    .await
    {
        Ok(to) => {
            let updated = sqlx::query_as::<_, DigestRecord>(
                "UPDATE ai_digests SET emailed_to = ?, status = 'EMAILED', error_message = NULL WHERE id = ?
                 RETURNING id, window_hours, provider, model, title, summary_markdown, summary_html, emailed_to, status, error_message, created_at",
            )
            .bind(&to)
            .bind(id)
            .fetch_one(&state.db)
            .await;

            match updated {
                Ok(row) => (StatusCode::OK, Json(row)).into_response(),
                Err(err) => json_error(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
            }
        }
        Err(err) => json_error(StatusCode::BAD_GATEWAY, err),
    }
}

pub async fn discord_saved_digest(
    _auth: ApiKeyAuth,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> Response {
    let digest = match sqlx::query_as::<_, DigestRecord>(
        "SELECT id, window_hours, provider, model, title, summary_markdown, summary_html, emailed_to, status, error_message, created_at
         FROM ai_digests WHERE id = ?",
    )
    .bind(id)
    .fetch_optional(&state.db)
    .await
    {
        Ok(Some(row)) => row,
        Ok(None) => return json_error(StatusCode::NOT_FOUND, "Resume tidak ditemukan"),
        Err(err) => {
            error!("Gagal memuat digest {}: {:?}", id, err);
            return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Gagal memuat resume");
        }
    };

    match dispatch_digest_to_discord(&state.db, &digest).await {
        Ok(sent) => (StatusCode::OK, Json(serde_json::json!({ "sent": sent }))).into_response(),
        Err(err) => json_error(StatusCode::BAD_GATEWAY, err),
    }
}
