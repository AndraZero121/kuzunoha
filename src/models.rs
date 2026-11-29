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
    #[serde(default)]
    pub ticket_id: Option<String>,
    #[serde(default)]
    pub trace_id: Option<String>,
    #[serde(default)]
    pub environment: Option<String>,
    #[serde(default)]
    pub host: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct StoredLog {
    pub service: String,
    pub level: String,
    pub message: String,
    pub metadata: Option<String>,
    pub ticket_id: Option<String>,
    pub trace_id: Option<String>,
    pub environment: Option<String>,
    pub host: Option<String>,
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
    pub ticket_id: Option<String>,
    pub trace_id: Option<String>,
    pub environment: Option<String>,
    pub host: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct TicketRecord {
    pub ticket_id: String,
    pub title: String,
    pub service: String,
    pub severity: String,
    pub status: String,
    pub environment: Option<String>,
    pub hit_count: i64,
    pub notes: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub resolved_at: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateTicketPayload {
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct StreamFilterQuery {
    pub level: Option<String>,
    pub service: Option<String>,
    pub ticket_id: Option<String>,
    pub environment: Option<String>,
    pub q: Option<String>,
    pub logs_only: Option<bool>,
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

#[derive(Debug, Clone, FromRow)]
pub struct NotificationChannelRow {
    pub id: i64,
    pub name: String,
    pub kind: String,
    pub target_config: String,
    pub enabled: bool,
    pub notify_down: bool,
    pub notify_recovery: bool,
    pub notify_ssl: bool,
    pub notify_error_logs: bool,
    pub cooldown_secs: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct NotificationChannelView {
    pub id: i64,
    pub name: String,
    pub kind: String,
    pub webhook_masked: String,
    pub enabled: bool,
    pub notify_down: bool,
    pub notify_recovery: bool,
    pub notify_ssl: bool,
    pub notify_error_logs: bool,
    pub cooldown_secs: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateNotificationChannelPayload {
    pub name: String,
    pub webhook_url: String,
    #[serde(default)]
    pub enabled: Option<bool>,
    #[serde(default)]
    pub notify_down: Option<bool>,
    #[serde(default)]
    pub notify_recovery: Option<bool>,
    #[serde(default)]
    pub notify_ssl: Option<bool>,
    #[serde(default)]
    pub notify_error_logs: Option<bool>,
    #[serde(default)]
    pub cooldown_secs: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateNotificationChannelPayload {
    pub name: Option<String>,
    pub webhook_url: Option<String>,
    pub enabled: Option<bool>,
    pub notify_down: Option<bool>,
    pub notify_recovery: Option<bool>,
    pub notify_ssl: Option<bool>,
    pub notify_error_logs: Option<bool>,
    pub cooldown_secs: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SendManualNotificationPayload {
    pub title: String,
    pub message: String,
    #[serde(default)]
    pub severity: Option<String>,
    #[serde(default)]
    pub channel_id: Option<i64>,
    #[serde(default)]
    pub ticket_id: Option<String>,
}

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct NotificationDeliveryRecord {
    pub id: i64,
    pub channel_id: Option<i64>,
    pub channel_name: String,
    pub event_type: String,
    pub summary: String,
    pub status: String,
    pub response_code: Option<i64>,
    pub error_message: Option<String>,
    pub delivered_at: String,
}

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct DigestRecord {
    pub id: i64,
    pub window_hours: i64,
    pub provider: String,
    pub model: String,
    pub title: String,
    pub summary_markdown: String,
    pub summary_html: String,
    pub emailed_to: Option<String>,
    pub status: String,
    pub error_message: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GenerateDigestPayload {
    #[serde(default)]
    pub window_hours: Option<i64>,
    #[serde(default)]
    pub send_email: Option<bool>,
    #[serde(default)]
    pub send_discord: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DigestSettingsView {
    pub ai_provider: String,
    pub ai_base_url: String,
    pub ai_model: String,
    pub ai_language: String,
    pub has_ai_key: bool,
    pub ai_key_masked: Option<String>,
    pub smtp_host: String,
    pub smtp_port: u16,
    pub smtp_username: String,
    pub has_smtp_password: bool,
    pub smtp_from: String,
    pub mailer_to: String,
    pub schedule_hours: i64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateDigestSettingsPayload {
    pub ai_provider: Option<String>,
    pub ai_base_url: Option<String>,
    pub ai_model: Option<String>,
    pub ai_language: Option<String>,
    pub ai_api_key: Option<String>,
    pub clear_ai_key: Option<bool>,
    pub smtp_host: Option<String>,
    pub smtp_port: Option<u16>,
    pub smtp_username: Option<String>,
    pub smtp_password: Option<String>,
    pub clear_smtp_password: Option<bool>,
    pub smtp_from: Option<String>,
    pub mailer_to: Option<String>,
    pub schedule_hours: Option<i64>,
}
