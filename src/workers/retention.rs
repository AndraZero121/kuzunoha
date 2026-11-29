use chrono::{Duration as ChronoDuration, Utc};
use sqlx::SqlitePool;
use std::{env, time::Duration};
use tokio::{sync::watch, time};
use tracing::{error, info};

#[derive(Debug, Default, PartialEq, Eq)]
pub struct PruneStats {
    pub deleted_logs: u64,
    pub deleted_checks: u64,
    pub deleted_deliveries: u64,
}

pub fn configured_retention_days() -> i64 {
    env::var("RETENTION_DAYS")
        .ok()
        .and_then(|v| v.trim().parse::<i64>().ok())
        .unwrap_or(30)
        .max(0)
}

/// Prune expired telemetry rows while preserving logs attached to unresolved tickets.
pub async fn prune_expired_records(
    pool: &SqlitePool,
    retention_days: i64,
) -> Result<PruneStats, sqlx::Error> {
    if retention_days <= 0 {
        return Ok(PruneStats::default());
    }

    let cutoff = (Utc::now() - ChronoDuration::days(retention_days)).to_rfc3339();

    let logs_res = sqlx::query(
        "DELETE FROM logs
         WHERE created_at < ?
           AND (ticket_id IS NULL OR ticket_id NOT IN (
               SELECT ticket_id FROM tickets WHERE status != 'RESOLVED'
           ))",
    )
    .bind(&cutoff)
    .execute(pool)
    .await?;

    let checks_res = sqlx::query("DELETE FROM uptime_checks WHERE checked_at < ?")
        .bind(&cutoff)
        .execute(pool)
        .await?;

    let deliveries_res = sqlx::query("DELETE FROM notification_deliveries WHERE delivered_at < ?")
        .bind(&cutoff)
        .execute(pool)
        .await?;

    Ok(PruneStats {
        deleted_logs: logs_res.rows_affected(),
        deleted_checks: checks_res.rows_affected(),
        deleted_deliveries: deliveries_res.rows_affected(),
    })
}

async fn wait_for_shutdown(rx: &mut watch::Receiver<bool>) {
    if *rx.borrow() {
        return;
    }
    while rx.changed().await.is_ok() {
        if *rx.borrow() {
            return;
        }
    }
}

pub async fn run_retention_worker(pool: SqlitePool, mut shutdown_rx: watch::Receiver<bool>) {
    let retention_days = configured_retention_days();
    if retention_days <= 0 {
        info!("Retention pruning worker dinonaktifkan (RETENTION_DAYS=0)");
        wait_for_shutdown(&mut shutdown_rx).await;
        return;
    }

    info!(
        "Retention pruning worker aktif ({} hari retensi)",
        retention_days
    );

    // Tunda 60 detik saat startup agar startup DB/API tetap responsif, lalu jalankan tiap 1 jam
    tokio::select! {
        _ = time::sleep(Duration::from_secs(60)) => {}
        _ = wait_for_shutdown(&mut shutdown_rx) => return,
    }

    let mut ticker = time::interval(Duration::from_secs(3600));
    ticker.set_missed_tick_behavior(time::MissedTickBehavior::Delay);

    loop {
        match prune_expired_records(&pool, retention_days).await {
            Ok(stats)
                if stats.deleted_logs > 0
                    || stats.deleted_checks > 0
                    || stats.deleted_deliveries > 0 =>
            {
                info!(
                    "Retention pruning selesai: {} logs, {} checks, {} deliveries dihapus",
                    stats.deleted_logs, stats.deleted_checks, stats.deleted_deliveries
                );
            }
            Ok(_) => {}
            Err(err) => {
                error!("Gagal menjalankan retention pruning: {:?}", err);
            }
        }

        tokio::select! {
            _ = ticker.tick() => {}
            _ = wait_for_shutdown(&mut shutdown_rx) => {
                info!("Retention worker berhenti dengan aman");
                break;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::sqlite::SqlitePoolOptions;

    #[tokio::test]
    async fn prunes_old_logs_and_checks_but_keeps_open_ticket_logs() {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();

        sqlx::query(
            "CREATE TABLE logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                service TEXT NOT NULL,
                level TEXT NOT NULL,
                message TEXT NOT NULL,
                metadata TEXT,
                ticket_id TEXT,
                trace_id TEXT,
                environment TEXT,
                host TEXT,
                created_at TEXT NOT NULL
            )",
        )
        .execute(&pool)
        .await
        .unwrap();

        sqlx::query(
            "CREATE TABLE tickets (
                ticket_id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                service TEXT NOT NULL,
                severity TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'OPEN',
                environment TEXT,
                hit_count INTEGER NOT NULL DEFAULT 1,
                notes TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                resolved_at TEXT
            )",
        )
        .execute(&pool)
        .await
        .unwrap();

        sqlx::query(
            "CREATE TABLE uptime_checks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                monitor_id INTEGER NOT NULL,
                is_up INTEGER NOT NULL,
                status_code INTEGER NOT NULL,
                latency_ms INTEGER NOT NULL,
                ssl_days_remaining INTEGER,
                error_message TEXT,
                checked_at TEXT NOT NULL
            )",
        )
        .execute(&pool)
        .await
        .unwrap();

        sqlx::query(
            "CREATE TABLE notification_deliveries (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                channel_id INTEGER,
                channel_name TEXT NOT NULL,
                event_type TEXT NOT NULL,
                summary TEXT NOT NULL,
                status TEXT NOT NULL,
                response_code INTEGER,
                error_message TEXT,
                delivered_at TEXT NOT NULL
            )",
        )
        .execute(&pool)
        .await
        .unwrap();

        let old_ts = (Utc::now() - ChronoDuration::days(45)).to_rfc3339();
        let fresh_ts = Utc::now().to_rfc3339();

        sqlx::query(
            "INSERT INTO tickets (ticket_id, title, service, severity, status, created_at, updated_at)
             VALUES ('KZN-OPEN', 'Open issue', 'api', 'ERROR', 'OPEN', ?, ?),
                    ('KZN-DONE', 'Closed issue', 'api', 'ERROR', 'RESOLVED', ?, ?)",
        )
        .bind(&old_ts)
        .bind(&old_ts)
        .bind(&old_ts)
        .bind(&old_ts)
        .execute(&pool)
        .await
        .unwrap();

        // Log lama biasa -> harus terhapus
        // Log lama dengan ticket RESOLVED -> harus terhapus
        // Log lama dengan ticket OPEN -> harus dipertahankan
        // Log baru -> harus dipertahankan
        sqlx::query(
            "INSERT INTO logs (service, level, message, ticket_id, created_at)
             VALUES ('api', 'INFO', 'old plain', NULL, ?),
                    ('api', 'ERROR', 'old closed', 'KZN-DONE', ?),
                    ('api', 'ERROR', 'old open', 'KZN-OPEN', ?),
                    ('api', 'INFO', 'fresh log', NULL, ?)",
        )
        .bind(&old_ts)
        .bind(&old_ts)
        .bind(&old_ts)
        .bind(&fresh_ts)
        .execute(&pool)
        .await
        .unwrap();

        sqlx::query(
            "INSERT INTO uptime_checks (monitor_id, is_up, status_code, latency_ms, checked_at)
             VALUES (1, 1, 200, 12, ?), (1, 1, 200, 15, ?)",
        )
        .bind(&old_ts)
        .bind(&fresh_ts)
        .execute(&pool)
        .await
        .unwrap();

        let stats = prune_expired_records(&pool, 30).await.unwrap();
        assert_eq!(stats.deleted_logs, 2);
        assert_eq!(stats.deleted_checks, 1);

        let remaining_messages: Vec<String> =
            sqlx::query_scalar("SELECT message FROM logs ORDER BY id ASC")
                .fetch_all(&pool)
                .await
                .unwrap();
        assert_eq!(remaining_messages, vec!["old open", "fresh log"]);
    }
}
