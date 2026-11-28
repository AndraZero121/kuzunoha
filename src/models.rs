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
