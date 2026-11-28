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
use chrono::Utc;

pub struct ApiKeyAuth;

impl FromRequestParts<AppState> for ApiKeyAuth {
    type Rejection = StatusCode;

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
            return Err(StatusCode::UNAUTHORIZED);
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

    let entry = StoredLog {
        service: service.to_string(),
        level: level.to_uppercase(),
        message: payload.message,
        metadata: payload.metadata.map(|m| m.to_string()),
        timestamp: Utc::now(),
    };

    // Masukkan ke antrean batch writer lebih dulu agar kegagalan antrean tidak membocorkan event ke SSE
    if state.log_tx.send(entry.clone()).await.is_err() {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }

    // Siarkan langsung ke dashboard aktif (abaikan jika belum ada client terhubung)
    let _ = state.live_tx.send(TelemetryEvent::Log(entry));

    StatusCode::ACCEPTED.into_response()
}
