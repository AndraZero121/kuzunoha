use crate::models::{StoredLog, TelemetryEvent};
use sqlx::SqlitePool;
use tokio::sync::{broadcast, mpsc, watch};

#[derive(Clone)]
pub struct AppState {
    pub db: SqlitePool,
    pub api_key: String,
    pub api_key_source: String,
    pub sync_env_key: bool,
    pub log_tx: mpsc::Sender<StoredLog>,
    pub live_tx: broadcast::Sender<TelemetryEvent>,
    pub shutdown_rx: watch::Receiver<bool>,
}
