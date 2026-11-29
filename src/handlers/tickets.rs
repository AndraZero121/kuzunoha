use crate::{
    handlers::{
        dashboard::{escape_like, json_error},
        ingest::ApiKeyAuth,
    },
    models::{TicketRecord, UpdateTicketPayload},
    state::AppState,
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use sqlx::{QueryBuilder, Sqlite};
use std::collections::HashMap;
use tracing::error;

#[derive(Debug, Deserialize)]
pub struct TicketsQuery {
    pub limit: Option<i64>,
    pub status: Option<String>,
    pub service: Option<String>,
    pub q: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct TicketsResponse {
    pub tickets: Vec<TicketRecord>,
    pub total: i64,
    pub status_counts: HashMap<String, i64>,
}

pub async fn list_tickets(
    State(state): State<AppState>,
    Query(query): Query<TicketsQuery>,
) -> Response {
    let limit = query.limit.unwrap_or(100).clamp(1, 500);
    let status = query
        .status
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("ALL"))
        .map(str::to_uppercase);
    let service = query
        .service
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let pattern = query
        .q
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{}%", escape_like(s)));

    let apply_filters = |qb: &mut QueryBuilder<Sqlite>| {
        let mut has_where = false;
        if let Some(st) = &status {
            qb.push(if has_where { " AND " } else { " WHERE " });
            qb.push("status = ");
            qb.push_bind(st.clone());
            has_where = true;
        }
        if let Some(svc) = &service {
            qb.push(if has_where { " AND " } else { " WHERE " });
            qb.push("service = ");
            qb.push_bind(svc.clone());
            has_where = true;
        }
        if let Some(like_pat) = &pattern {
            qb.push(if has_where { " AND " } else { " WHERE " });
            qb.push("(ticket_id LIKE ");
            qb.push_bind(like_pat.clone());
            qb.push(" ESCAPE '\\' OR title LIKE ");
            qb.push_bind(like_pat.clone());
            qb.push(" ESCAPE '\\' OR service LIKE ");
            qb.push_bind(like_pat.clone());
            qb.push(" ESCAPE '\\')");
        }
    };

    let mut rows_qb: QueryBuilder<Sqlite> = QueryBuilder::new(
        "SELECT ticket_id, title, service, severity, status, environment, hit_count, notes, created_at, updated_at, resolved_at FROM tickets",
    );
    apply_filters(&mut rows_qb);
    rows_qb.push(
        " ORDER BY CASE status WHEN 'OPEN' THEN 0 WHEN 'ACKNOWLEDGED' THEN 1 ELSE 2 END, updated_at DESC LIMIT ",
    );
    rows_qb.push_bind(limit);

    let tickets = match rows_qb
        .build_query_as::<TicketRecord>()
        .fetch_all(&state.db)
        .await
    {
        Ok(rows) => rows,
        Err(err) => {
            error!("Gagal memuat daftar incident tickets: {:?}", err);
            return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Gagal memuat tickets");
        }
    };

    let mut count_qb: QueryBuilder<Sqlite> = QueryBuilder::new("SELECT COUNT(*) FROM tickets");
    apply_filters(&mut count_qb);

    let total: i64 = count_qb
        .build_query_scalar::<i64>()
        .fetch_one(&state.db)
        .await
        .unwrap_or(0);

    let grouped: Vec<(String, i64)> =
        sqlx::query_as("SELECT status, COUNT(*) FROM tickets GROUP BY status")
            .fetch_all(&state.db)
            .await
            .unwrap_or_default();

    Json(TicketsResponse {
        tickets,
        total,
        status_counts: grouped.into_iter().collect(),
    })
    .into_response()
}

pub async fn update_ticket(
    _auth: ApiKeyAuth,
    State(state): State<AppState>,
    Path(ticket_id): Path<String>,
    Json(payload): Json<UpdateTicketPayload>,
) -> Response {
    let existing = match sqlx::query_as::<_, TicketRecord>(
        "SELECT ticket_id, title, service, severity, status, environment, hit_count, notes, created_at, updated_at, resolved_at
         FROM tickets WHERE ticket_id = ?",
    )
    .bind(&ticket_id)
    .fetch_optional(&state.db)
    .await
    {
        Ok(Some(row)) => row,
        Ok(None) => return json_error(StatusCode::NOT_FOUND, "Ticket tidak ditemukan"),
        Err(err) => {
            error!("Gagal membaca ticket {}: {:?}", ticket_id, err);
            return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Gagal memuat ticket");
        }
    };

    let next_status = match payload.status.as_deref() {
        Some(raw) => {
            let norm = raw.trim().to_uppercase();
            if !matches!(norm.as_str(), "OPEN" | "ACKNOWLEDGED" | "RESOLVED") {
                return json_error(
                    StatusCode::BAD_REQUEST,
                    "Status ticket harus OPEN, ACKNOWLEDGED, atau RESOLVED",
                );
            }
            norm
        }
        None => existing.status.clone(),
    };

    let now = Utc::now().to_rfc3339();
    let resolved_at = if next_status == "RESOLVED" {
        existing.resolved_at.or_else(|| Some(now.clone()))
    } else {
        None
    };

    let notes = match payload.notes {
        Some(raw) => {
            let trimmed = raw.trim().to_string();
            (!trimmed.is_empty()).then_some(trimmed)
        }
        None => existing.notes,
    };

    match sqlx::query_as::<_, TicketRecord>(
        "UPDATE tickets
         SET status = ?, notes = ?, updated_at = ?, resolved_at = ?
         WHERE ticket_id = ?
         RETURNING ticket_id, title, service, severity, status, environment, hit_count, notes, created_at, updated_at, resolved_at",
    )
    .bind(&next_status)
    .bind(&notes)
    .bind(&now)
    .bind(&resolved_at)
    .bind(&ticket_id)
    .fetch_one(&state.db)
    .await
    {
        Ok(updated) => (StatusCode::OK, Json(updated)).into_response(),
        Err(err) => {
            error!("Gagal memperbarui ticket {}: {:?}", ticket_id, err);
            json_error(StatusCode::INTERNAL_SERVER_ERROR, "Gagal memperbarui ticket")
        }
    }
}
