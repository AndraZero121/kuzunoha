use crate::{
    handlers::ingest::ApiKeyAuth,
    models::{
        CreateMonitorPayload, LogRecord, MonitorSummary, MonitorTarget, UpdateMonitorPayload,
        UptimeCheckRecord,
    },
    state::AppState,
    workers::uptime_poller,
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};
use serde::{Deserialize, Serialize};
use sqlx::{QueryBuilder, Sqlite};
use std::collections::HashMap;
use tracing::error;
use url::Url;

#[derive(Debug, Deserialize)]
pub struct LogsQuery {
    pub limit: Option<i64>,
    pub level: Option<String>,
    pub service: Option<String>,
    pub ticket_id: Option<String>,
    pub trace_id: Option<String>,
    pub environment: Option<String>,
    pub q: Option<String>,
    pub format: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct LogsResponse {
    pub logs: Vec<LogRecord>,
    pub total: i64,
    pub level_counts: HashMap<String, i64>,
}

#[derive(Debug, Serialize)]
pub struct MonitorsResponse {
    pub monitors: Vec<MonitorSummary>,
}

#[derive(Debug, Serialize)]
struct ErrorBody {
    error: String,
}

pub(crate) fn json_error(status: StatusCode, message: impl Into<String>) -> Response {
    (
        status,
        Json(ErrorBody {
            error: message.into(),
        }),
    )
        .into_response()
}

pub(crate) fn escape_like(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '\\' | '%' | '_' => {
                out.push('\\');
                out.push(ch);
            }
            _ => out.push(ch),
        }
    }
    out
}

#[derive(Debug, Default)]
struct ParsedLogFilters {
    limit: i64,
    level: Option<String>,
    service: Option<String>,
    ticket_id: Option<String>,
    trace_id: Option<String>,
    environment: Option<String>,
    pattern: Option<String>,
}

fn clean_opt(raw: Option<&str>) -> Option<String> {
    raw.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn parse_logs_query(query: &LogsQuery, max_limit: i64) -> ParsedLogFilters {
    ParsedLogFilters {
        limit: query.limit.unwrap_or(100).clamp(1, max_limit),
        level: query
            .level
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("ALL"))
            .map(str::to_uppercase),
        service: clean_opt(query.service.as_deref()),
        ticket_id: clean_opt(query.ticket_id.as_deref()),
        trace_id: clean_opt(query.trace_id.as_deref()),
        environment: clean_opt(query.environment.as_deref()),
        pattern: clean_opt(query.q.as_deref()).map(|s| format!("%{}%", escape_like(&s))),
    }
}

fn push_log_filters(qb: &mut QueryBuilder<Sqlite>, filters: &ParsedLogFilters) {
    let mut has_where = false;

    let mut add_eq = |col: &str, val: &Option<String>| {
        if let Some(v) = val {
            qb.push(if has_where { " AND " } else { " WHERE " });
            qb.push(col);
            qb.push(" = ");
            qb.push_bind(v.clone());
            has_where = true;
        }
    };

    add_eq("level", &filters.level);
    add_eq("service", &filters.service);
    add_eq("ticket_id", &filters.ticket_id);
    add_eq("trace_id", &filters.trace_id);
    add_eq("environment", &filters.environment);

    if let Some(like_pat) = &filters.pattern {
        qb.push(if has_where { " AND " } else { " WHERE " });
        qb.push("(message LIKE ");
        qb.push_bind(like_pat.clone());
        qb.push(" ESCAPE '\\' OR service LIKE ");
        qb.push_bind(like_pat.clone());
        qb.push(" ESCAPE '\\' OR COALESCE(ticket_id, '') LIKE ");
        qb.push_bind(like_pat.clone());
        qb.push(" ESCAPE '\\' OR COALESCE(trace_id, '') LIKE ");
        qb.push_bind(like_pat.clone());
        qb.push(" ESCAPE '\\' OR COALESCE(metadata, '') LIKE ");
        qb.push_bind(like_pat.clone());
        qb.push(" ESCAPE '\\')");
    }
}

fn validate_monitor_input(name: &str, raw_url: &str) -> Result<(String, String), String> {
    let trimmed_name = name.trim();
    if trimmed_name.is_empty() {
        return Err("Nama monitor tidak boleh kosong".to_string());
    }

    let trimmed_url = raw_url.trim();
    let parsed = Url::parse(trimmed_url).map_err(|_| "Format URL tidak valid".to_string())?;
    let scheme = parsed.scheme();
    if !scheme.eq_ignore_ascii_case("http") && !scheme.eq_ignore_ascii_case("https") {
        return Err("URL harus menggunakan skema http:// atau https://".to_string());
    }
    if parsed.host_str().is_none() {
        return Err("URL monitor harus memiliki host yang valid".to_string());
    }

    Ok((trimmed_name.to_string(), parsed.to_string()))
}

fn is_unique_violation(err: &sqlx::Error) -> bool {
    match err {
        sqlx::Error::Database(db_err) => {
            db_err.is_unique_violation() || db_err.message().contains("UNIQUE constraint failed")
        }
        _ => false,
    }
}

pub fn mask_api_key(raw: &str) -> String {
    let chars: Vec<char> = raw.chars().collect();
    if chars.is_empty() {
        return String::new();
    }
    if chars.len() <= 8 {
        let head: String = chars.iter().take(2).collect();
        let tail: String = chars
            .iter()
            .rev()
            .take(2)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect();
        return format!("{head}••••{tail}");
    }
    let head: String = chars.iter().take(4).collect();
    let tail: String = chars[chars.len() - 4..].iter().collect();
    format!("{head}••••{tail}")
}

pub async fn health() -> impl IntoResponse {
    (
        StatusCode::OK,
        Json(serde_json::json!({
            "status": "ok",
            "version": env!("CARGO_PKG_VERSION"),
        })),
    )
}

pub async fn dashboard_config(State(state): State<AppState>) -> impl IntoResponse {
    let api_key_configured = !state.api_key.is_empty();
    let exposed_key = if state.sync_env_key && api_key_configured {
        Some(state.api_key.clone())
    } else {
        None
    };

    (
        StatusCode::OK,
        Json(serde_json::json!({
            "version": env!("CARGO_PKG_VERSION"),
            "api_key_configured": api_key_configured,
            "api_key_source": state.api_key_source,
            "api_key_masked": mask_api_key(&state.api_key),
            "sync_enabled": state.sync_env_key,
            "ingest_api_key": exposed_key,
        })),
    )
}

pub async fn list_logs(State(state): State<AppState>, Query(query): Query<LogsQuery>) -> Response {
    let filters = parse_logs_query(&query, 500);

    let mut rows_qb: QueryBuilder<Sqlite> = QueryBuilder::new(
        "SELECT id, service, level, message, metadata, ticket_id, trace_id, environment, host, created_at FROM logs",
    );
    push_log_filters(&mut rows_qb, &filters);
    rows_qb.push(" ORDER BY id DESC LIMIT ");
    rows_qb.push_bind(filters.limit);

    let logs = match rows_qb
        .build_query_as::<LogRecord>()
        .fetch_all(&state.db)
        .await
    {
        Ok(rows) => rows,
        Err(err) => {
            error!("Gagal membaca logs dari SQLite: {:?}", err);
            return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Gagal memuat logs");
        }
    };

    let mut count_qb: QueryBuilder<Sqlite> = QueryBuilder::new("SELECT COUNT(*) FROM logs");
    push_log_filters(&mut count_qb, &filters);

    let total: i64 = match count_qb
        .build_query_scalar::<i64>()
        .fetch_one(&state.db)
        .await
    {
        Ok(n) => n,
        Err(err) => {
            error!("Gagal menghitung logs di SQLite: {:?}", err);
            return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Gagal menghitung logs");
        }
    };

    let grouped: Vec<(String, i64)> =
        match sqlx::query_as("SELECT level, COUNT(*) FROM logs GROUP BY level")
            .fetch_all(&state.db)
            .await
        {
            Ok(rows) => rows,
            Err(err) => {
                error!("Gagal membaca ringkasan level log: {:?}", err);
                Vec::new()
            }
        };

    let level_counts = grouped.into_iter().collect();

    Json(LogsResponse {
        logs,
        total,
        level_counts,
    })
    .into_response()
}

fn csv_cell(raw: &str) -> String {
    let safe = raw.replace('"', "\"\"");
    format!("\"{safe}\"")
}

pub async fn export_logs(
    State(state): State<AppState>,
    Query(query): Query<LogsQuery>,
) -> Response {
    let filters = parse_logs_query(&query, 5000);
    let format = query
        .format
        .as_deref()
        .unwrap_or("ndjson")
        .trim()
        .to_lowercase();

    let mut rows_qb: QueryBuilder<Sqlite> = QueryBuilder::new(
        "SELECT id, service, level, message, metadata, ticket_id, trace_id, environment, host, created_at FROM logs",
    );
    push_log_filters(&mut rows_qb, &filters);
    rows_qb.push(" ORDER BY id DESC LIMIT ");
    rows_qb.push_bind(filters.limit);

    let logs = match rows_qb
        .build_query_as::<LogRecord>()
        .fetch_all(&state.db)
        .await
    {
        Ok(rows) => rows,
        Err(err) => {
            error!("Gagal mengekspor logs: {:?}", err);
            return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Gagal mengekspor logs");
        }
    };

    if format == "csv" {
        let mut out = String::from(
            "id,created_at,level,service,ticket_id,trace_id,environment,host,message,metadata\n",
        );
        for row in logs {
            out.push_str(&format!(
                "{},{},{},{},{},{},{},{},{},{}\n",
                row.id,
                csv_cell(&row.created_at),
                csv_cell(&row.level),
                csv_cell(&row.service),
                csv_cell(row.ticket_id.as_deref().unwrap_or("")),
                csv_cell(row.trace_id.as_deref().unwrap_or("")),
                csv_cell(row.environment.as_deref().unwrap_or("")),
                csv_cell(row.host.as_deref().unwrap_or("")),
                csv_cell(&row.message),
                csv_cell(row.metadata.as_deref().unwrap_or("")),
            ));
        }
        return (
            [
                (header::CONTENT_TYPE, "text/csv; charset=utf-8"),
                (
                    header::CONTENT_DISPOSITION,
                    "attachment; filename=\"kuzunoha-logs.csv\"",
                ),
            ],
            out,
        )
            .into_response();
    }

    let mut ndjson = String::new();
    for row in logs {
        if let Ok(line) = serde_json::to_string(&row) {
            ndjson.push_str(&line);
            ndjson.push('\n');
        }
    }

    (
        [
            (header::CONTENT_TYPE, "application/x-ndjson; charset=utf-8"),
            (
                header::CONTENT_DISPOSITION,
                "attachment; filename=\"kuzunoha-logs.ndjson\"",
            ),
        ],
        ndjson,
    )
        .into_response()
}

pub async fn list_monitors(State(state): State<AppState>) -> Response {
    let monitors = match sqlx::query_as::<_, MonitorTarget>(
        "SELECT id, name, url, active FROM monitors ORDER BY id ASC",
    )
    .fetch_all(&state.db)
    .await
    {
        Ok(rows) => rows,
        Err(err) => {
            error!("Gagal membaca daftar monitors: {:?}", err);
            return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Gagal memuat monitors");
        }
    };

    let checks = match sqlx::query_as::<_, UptimeCheckRecord>(
        "SELECT id, monitor_id, is_up, status_code, latency_ms, ssl_days_remaining, error_message, checked_at
         FROM (
             SELECT *,
                    ROW_NUMBER() OVER (PARTITION BY monitor_id ORDER BY id DESC) AS rn
             FROM uptime_checks
         )
         WHERE rn <= 50
         ORDER BY monitor_id ASC, id DESC",
    )
    .fetch_all(&state.db)
    .await
    {
        Ok(rows) => rows,
        Err(err) => {
            error!("Gagal membaca riwayat uptime_checks: {:?}", err);
            return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Gagal memuat riwayat uptime");
        }
    };

    let mut checks_by_monitor: HashMap<i64, Vec<UptimeCheckRecord>> = HashMap::new();
    for check in checks {
        checks_by_monitor
            .entry(check.monitor_id)
            .or_default()
            .push(check);
    }

    let summaries = monitors
        .into_iter()
        .map(|monitor| {
            let mut list = checks_by_monitor.remove(&monitor.id).unwrap_or_default();
            let total_checks = list.len();
            let (uptime_pct, avg_latency_ms) = if total_checks > 0 {
                let up_count = list.iter().filter(|c| c.is_up).count();
                let pct = ((up_count as f64 / total_checks as f64) * 10000.0).round() / 100.0;
                let sum_lat: i64 = list.iter().map(|c| c.latency_ms).sum();
                (Some(pct), Some(sum_lat / total_checks as i64))
            } else {
                (None, None)
            };

            let latest_check = list.first().cloned();
            list.truncate(24);
            list.reverse();

            MonitorSummary {
                id: monitor.id,
                name: monitor.name,
                url: monitor.url,
                active: monitor.active,
                uptime_pct,
                avg_latency_ms,
                latest_check,
                recent_checks: list,
            }
        })
        .collect();

    Json(MonitorsResponse {
        monitors: summaries,
    })
    .into_response()
}

pub async fn create_monitor(
    _auth: ApiKeyAuth,
    State(state): State<AppState>,
    Json(payload): Json<CreateMonitorPayload>,
) -> Response {
    let (name, url) = match validate_monitor_input(&payload.name, &payload.url) {
        Ok(v) => v,
        Err(msg) => return json_error(StatusCode::BAD_REQUEST, msg),
    };
    let active = payload.active.unwrap_or(true);

    let created = sqlx::query_as::<_, MonitorTarget>(
        "INSERT INTO monitors (name, url, active)
         VALUES (?, ?, ?)
         RETURNING id, name, url, active",
    )
    .bind(&name)
    .bind(&url)
    .bind(active)
    .fetch_one(&state.db)
    .await;

    match created {
        Ok(monitor) => (StatusCode::CREATED, Json(monitor)).into_response(),
        Err(err) if is_unique_violation(&err) => {
            json_error(StatusCode::CONFLICT, "URL monitor sudah terdaftar")
        }
        Err(err) => {
            error!("Gagal membuat monitor baru: {:?}", err);
            json_error(StatusCode::INTERNAL_SERVER_ERROR, "Gagal menyimpan monitor")
        }
    }
}

pub async fn update_monitor(
    _auth: ApiKeyAuth,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(payload): Json<UpdateMonitorPayload>,
) -> Response {
    let existing = match sqlx::query_as::<_, MonitorTarget>(
        "SELECT id, name, url, active FROM monitors WHERE id = ?",
    )
    .bind(id)
    .fetch_optional(&state.db)
    .await
    {
        Ok(Some(row)) => row,
        Ok(None) => return json_error(StatusCode::NOT_FOUND, "Monitor tidak ditemukan"),
        Err(err) => {
            error!("Gagal membaca monitor {}: {:?}", id, err);
            return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Gagal memuat monitor");
        }
    };

    let raw_name = payload.name.as_deref().unwrap_or(&existing.name);
    let raw_url = payload.url.as_deref().unwrap_or(&existing.url);
    let (name, url) = match validate_monitor_input(raw_name, raw_url) {
        Ok(v) => v,
        Err(msg) => return json_error(StatusCode::BAD_REQUEST, msg),
    };
    let active = payload.active.unwrap_or(existing.active);

    let updated = sqlx::query_as::<_, MonitorTarget>(
        "UPDATE monitors
         SET name = ?, url = ?, active = ?
         WHERE id = ?
         RETURNING id, name, url, active",
    )
    .bind(&name)
    .bind(&url)
    .bind(active)
    .bind(id)
    .fetch_one(&state.db)
    .await;

    match updated {
        Ok(monitor) => (StatusCode::OK, Json(monitor)).into_response(),
        Err(err) if is_unique_violation(&err) => json_error(
            StatusCode::CONFLICT,
            "URL monitor sudah digunakan target lain",
        ),
        Err(err) => {
            error!("Gagal memperbarui monitor {}: {:?}", id, err);
            json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Gagal memperbarui monitor",
            )
        }
    }
}

pub async fn delete_monitor(
    _auth: ApiKeyAuth,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> Response {
    match sqlx::query("DELETE FROM monitors WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await
    {
        Ok(res) if res.rows_affected() == 0 => {
            json_error(StatusCode::NOT_FOUND, "Monitor tidak ditemukan")
        }
        Ok(_) => StatusCode::NO_CONTENT.into_response(),
        Err(err) => {
            error!("Gagal menghapus monitor {}: {:?}", id, err);
            json_error(StatusCode::INTERNAL_SERVER_ERROR, "Gagal menghapus monitor")
        }
    }
}

pub async fn trigger_monitor_check(
    _auth: ApiKeyAuth,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> Response {
    let target = match sqlx::query_as::<_, MonitorTarget>(
        "SELECT id, name, url, active FROM monitors WHERE id = ?",
    )
    .bind(id)
    .fetch_optional(&state.db)
    .await
    {
        Ok(Some(row)) => row,
        Ok(None) => return json_error(StatusCode::NOT_FOUND, "Monitor tidak ditemukan"),
        Err(err) => {
            error!("Gagal membaca monitor {}: {:?}", id, err);
            return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Gagal memuat monitor");
        }
    };

    let event = uptime_poller::check_target_now(&state.db, &state.live_tx, target).await;
    (StatusCode::OK, Json(event)).into_response()
}
