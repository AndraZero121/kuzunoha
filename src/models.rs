use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct IngestLogPayload {
    pub service: String,
    pub level: String,
    pub message: String,
    #[serde(default)]
    pub metadata: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize)]
pub struct StoredLog {
    pub service: String,
    pub level: String,
    pub message: String,
    pub metadata: Option<String>,
    pub timestamp: DateTime<Utc>,
}

#[derive(Debug, Clone, FromRow, Serialize, Deserialize)]
pub struct MonitorTarget {
    pub id: i64,
    pub name: String,
    pub url: String,
    pub active: bool,
}

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct LogRecord {
    pub id: i64,
    pub service: String,
    pub level: String,
    pub message: String,
    pub metadata: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct UptimeCheckRecord {
    pub id: i64,
    pub monitor_id: i64,
    pub is_up: bool,
    pub status_code: i64,
    pub latency_ms: i64,
    pub ssl_days_remaining: Option<i64>,
    pub error_message: Option<String>,
    pub checked_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct MonitorSummary {
    pub id: i64,
    pub name: String,
    pub url: String,
    pub active: bool,
    pub uptime_pct: Option<f64>,
    pub avg_latency_ms: Option<i64>,
    pub latest_check: Option<UptimeCheckRecord>,
    pub recent_checks: Vec<UptimeCheckRecord>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateMonitorPayload {
    pub name: String,
    pub url: String,
    #[serde(default)]
    pub active: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateMonitorPayload {
    pub name: Option<String>,
    pub url: Option<String>,
    pub active: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", content = "payload")]
pub enum TelemetryEvent {
    Log(StoredLog),
    Uptime {
        monitor_id: i64,
        name: String,
        target: String,
        is_up: bool,
        status: u16,
        latency_ms: u64,
        ssl_days_remaining: Option<i64>,
        error: Option<String>,
        checked_at: DateTime<Utc>,
    },
}
