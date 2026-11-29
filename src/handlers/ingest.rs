use crate::{
    models::{IngestLogPayload, StoredLog, TelemetryEvent},
    state::AppState,
};
use axum::{
    Json,
    extract::{FromRequestParts, State},
    http::{StatusCode, request::Parts},
    response::{IntoResponse, Response},
};
use chrono::{DateTime, Utc};
use std::fmt::Write as _;

pub struct ApiKeyAuth;

impl FromRequestParts<AppState> for ApiKeyAuth {
    type Rejection = Response;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let provided_key = parts
            .headers
            .get("x-api-key")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");

        if state.api_key.is_empty()
            || !constant_time_eq(provided_key.as_bytes(), state.api_key.as_bytes())
        {
            return Err((
                StatusCode::UNAUTHORIZED,
                Json(serde_json::json!({
                    "error": "Unauthorized: INGEST_API_KEY pada header x-api-key tidak cocok atau kosong. Pastikan UI tersambung ke .env atau perbarui API Key."
                })),
            )
                .into_response());
        }

        Ok(Self)
    }
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }

    let mut diff = 0u8;
    for (&lhs, &rhs) in a.iter().zip(b.iter()) {
        diff |= lhs ^ rhs;
    }
    diff == 0
}

fn normalize_opt(value: Option<String>) -> Option<String> {
    value
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

/// Generate an incident ticket identifier in `KZN-YYYYMMDD-XXXXXX` format.
pub fn generate_ticket_id(now: DateTime<Utc>) -> String {
    let mut bytes = [0u8; 3];
    if rustls::crypto::ring::default_provider()
        .secure_random
        .fill(&mut bytes)
        .is_err()
    {
        let nanos = now.timestamp_subsec_nanos();
        bytes = [
            (nanos & 0xff) as u8,
            ((nanos >> 8) & 0xff) as u8,
            ((nanos >> 16) & 0xff) as u8,
        ];
    }

    let mut out = String::with_capacity(19);
    let _ = write!(
        &mut out,
        "KZN-{}-{:02X}{:02X}{:02X}",
        now.format("%Y%m%d"),
        bytes[0],
        bytes[1],
        bytes[2]
    );
    out
}

pub async fn ingest_log(
    _auth: ApiKeyAuth,
    State(state): State<AppState>,
    Json(payload): Json<IngestLogPayload>,
) -> Response {
    let service = payload.service.trim();
    let level = payload.level.trim();

    if service.is_empty() || level.is_empty() || payload.message.trim().is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            "Field service, level, dan message tidak boleh kosong",
        )
            .into_response();
    }

    let level_upper = level.to_uppercase();
    let now = Utc::now();

    let provided_ticket = normalize_opt(payload.ticket_id);
    let ticket_id = match provided_ticket {
        Some(t) => Some(t),
        None if matches!(level_upper.as_str(), "ERROR" | "FATAL") => Some(generate_ticket_id(now)),
        None => None,
    };

    let entry = StoredLog {
        service: service.to_string(),
        level: level_upper,
        message: payload.message,
        metadata: payload.metadata.map(|m| m.to_string()),
        ticket_id,
        trace_id: normalize_opt(payload.trace_id),
        environment: normalize_opt(payload.environment),
        host: normalize_opt(payload.host),
        timestamp: now,
    };

    // Masukkan ke antrean batch writer lebih dulu agar kegagalan antrean tidak membocorkan event ke SSE
    if state.log_tx.send(entry.clone()).await.is_err() {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }

    // Siarkan langsung ke dashboard aktif (abaikan jika belum ada client terhubung)
    let _ = state.live_tx.send(TelemetryEvent::Log(entry.clone()));

    (
        StatusCode::ACCEPTED,
        Json(serde_json::json!({
            "accepted": true,
            "ticket_id": entry.ticket_id,
            "timestamp": entry.timestamp,
        })),
    )
        .into_response()
}
