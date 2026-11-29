use crate::models::StoredLog;
use sqlx::{QueryBuilder, Sqlite, SqlitePool};
use std::time::Duration;
use tokio::{sync::mpsc, time};
use tracing::{error, info};

const MAX_BATCH_SIZE: usize = 100;

pub async fn run_log_writer(pool: SqlitePool, mut rx: mpsc::Receiver<StoredLog>) {
    let mut buffer: Vec<StoredLog> = Vec::with_capacity(MAX_BATCH_SIZE);
    let mut flush_interval = time::interval(Duration::from_millis(500));
    flush_interval.set_missed_tick_behavior(time::MissedTickBehavior::Delay);

    loop {
        tokio::select! {
            maybe_log = rx.recv() => {
                match maybe_log {
                    Some(log) => {
                        buffer.push(log);
                        if buffer.len() >= MAX_BATCH_SIZE {
                            flush_batch(&pool, &mut buffer).await;
                        }
                    }
                    None => {
                        flush_batch(&pool, &mut buffer).await;
                        info!("Log writer berhenti setelah mem-flush sisa buffer");
                        break;
                    }
                }
            }
            _ = flush_interval.tick() => {
                flush_batch(&pool, &mut buffer).await;
            }
        }
    }
}

fn summarize_ticket_title(message: &str) -> String {
    let first_line = message.lines().next().unwrap_or(message).trim();
    let mut chars = first_line.chars();
    let truncated: String = chars.by_ref().take(120).collect();
    if chars.next().is_some() {
        format!("{truncated}...")
    } else if truncated.is_empty() {
        "Telemetry incident".to_string()
    } else {
        truncated
    }
}

async fn flush_batch(pool: &SqlitePool, buffer: &mut Vec<StoredLog>) {
    if buffer.is_empty() {
        return;
    }

    let entries: Vec<StoredLog> = std::mem::take(buffer);
    let count = entries.len();

    let mut tx = match pool.begin().await {
        Ok(tx) => tx,
        Err(err) => {
            error!("Gagal memulai transaksi batch log_writer: {:?}", err);
            return;
        }
    };

    let mut query_builder: QueryBuilder<Sqlite> = QueryBuilder::new(
        "INSERT INTO logs (service, level, message, metadata, ticket_id, trace_id, environment, host, created_at) ",
    );

    query_builder.push_values(entries.iter(), |mut b, log| {
        b.push_bind(&log.service)
            .push_bind(&log.level)
            .push_bind(&log.message)
            .push_bind(&log.metadata)
            .push_bind(&log.ticket_id)
            .push_bind(&log.trace_id)
            .push_bind(&log.environment)
            .push_bind(&log.host)
            .push_bind(log.timestamp.to_rfc3339());
    });

    if let Err(err) = query_builder.build().execute(&mut *tx).await {
        error!("Gagal melakukan batch insert {} log: {:?}", count, err);
        let _ = tx.rollback().await;
        return;
    }

    for log in &entries {
        let Some(ticket_id) = log.ticket_id.as_deref() else {
            continue;
        };

        let title = summarize_ticket_title(&log.message);
        let ts = log.timestamp.to_rfc3339();
        if let Err(err) = sqlx::query(
            "INSERT INTO tickets
                (ticket_id, title, service, severity, status, environment, hit_count, notes, created_at, updated_at, resolved_at)
             VALUES (?, ?, ?, ?, 'OPEN', ?, 1, NULL, ?, ?, NULL)
             ON CONFLICT(ticket_id) DO UPDATE SET
                hit_count = tickets.hit_count + 1,
                updated_at = excluded.updated_at,
                severity = CASE
                    WHEN tickets.severity = 'FATAL' OR excluded.severity = 'FATAL' THEN 'FATAL'
                    WHEN tickets.severity = 'ERROR' OR excluded.severity = 'ERROR' THEN 'ERROR'
                    ELSE excluded.severity
                END,
                environment = COALESCE(tickets.environment, excluded.environment),
                status = CASE WHEN tickets.status = 'RESOLVED' THEN 'OPEN' ELSE tickets.status END,
                resolved_at = CASE WHEN tickets.status = 'RESOLVED' THEN NULL ELSE tickets.resolved_at END",
        )
        .bind(ticket_id)
        .bind(&title)
        .bind(&log.service)
        .bind(&log.level)
        .bind(&log.environment)
        .bind(&ts)
        .bind(&ts)
        .execute(&mut *tx)
        .await
        {
            error!("Gagal upsert incident ticket {}: {:?}", ticket_id, err);
            let _ = tx.rollback().await;
            return;
        }
    }

    if let Err(err) = tx.commit().await {
        error!("Gagal commit transaksi batch {} log: {:?}", count, err);
    } else {
        info!("Berhasil menyimpan {} log ke SQLite", count);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Utc;
    use sqlx::sqlite::SqlitePoolOptions;

    async fn setup_logs_db() -> SqlitePool {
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

        pool
    }

    fn make_log(service: &str, level: &str, message: &str, ticket_id: Option<&str>) -> StoredLog {
        StoredLog {
            service: service.into(),
            level: level.into(),
            message: message.into(),
            metadata: Some(r#"{"ok":true}"#.into()),
            ticket_id: ticket_id.map(str::to_string),
            trace_id: Some("trace-abc".into()),
            environment: Some("prod".into()),
            host: Some("node-1".into()),
            timestamp: Utc::now(),
        }
    }

    #[tokio::test]
    async fn flushes_remaining_logs_and_exits_when_sender_drops() {
        let pool = setup_logs_db().await;
        let (tx, rx) = mpsc::channel(16);

        let handle = tokio::spawn(run_log_writer(pool.clone(), rx));

        for i in 0..5 {
            tx.send(make_log("auth", "INFO", &format!("event {}", i), None))
                .await
                .unwrap();
        }

        // Drop sender sebelum interval 500ms; worker harus flush sisa buffer dan berhenti segera
        drop(tx);
        tokio::time::timeout(Duration::from_secs(2), handle)
            .await
            .expect("log_writer seharusnya berhenti setelah sender ditutup")
            .unwrap();

        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM logs")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(count, 5);
    }

    #[tokio::test]
    async fn flushes_immediately_when_batch_reaches_limit() {
        let pool = setup_logs_db().await;
        let (tx, rx) = mpsc::channel(256);

        let handle = tokio::spawn(run_log_writer(pool.clone(), rx));

        for i in 0..MAX_BATCH_SIZE {
            tx.send(make_log("api", "WARN", &format!("msg {}", i), None))
                .await
                .unwrap();
        }

        let mut count = 0i64;
        for _ in 0..40 {
            count = sqlx::query_scalar("SELECT COUNT(*) FROM logs")
                .fetch_one(&pool)
                .await
                .unwrap();
            if count == MAX_BATCH_SIZE as i64 {
                break;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        assert_eq!(count, MAX_BATCH_SIZE as i64);

        drop(tx);
        handle.await.unwrap();
    }

    #[tokio::test]
    async fn correlates_and_reopens_resolved_tickets_on_new_error() {
        let pool = setup_logs_db().await;
        let (tx, rx) = mpsc::channel(16);
        let handle = tokio::spawn(run_log_writer(pool.clone(), rx));

        tx.send(make_log(
            "checkout",
            "ERROR",
            "Payment gateway timeout",
            Some("KZN-20261129-AAAAAA"),
        ))
        .await
        .unwrap();

        let mut created = 0i64;
        for _ in 0..40 {
            created = sqlx::query_scalar("SELECT COUNT(*) FROM tickets")
                .fetch_one(&pool)
                .await
                .unwrap();
            if created == 1 {
                break;
            }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
        assert_eq!(created, 1);

        sqlx::query(
            "UPDATE tickets SET status = 'RESOLVED', resolved_at = updated_at WHERE ticket_id = ?",
        )
        .bind("KZN-20261129-AAAAAA")
        .execute(&pool)
        .await
        .unwrap();

        tx.send(make_log(
            "checkout",
            "FATAL",
            "Payment gateway still down",
            Some("KZN-20261129-AAAAAA"),
        ))
        .await
        .unwrap();

        drop(tx);
        handle.await.unwrap();

        let row: (String, String, i64, Option<String>) = sqlx::query_as(
            "SELECT status, severity, hit_count, resolved_at FROM tickets WHERE ticket_id = ?",
        )
        .bind("KZN-20261129-AAAAAA")
        .fetch_one(&pool)
        .await
        .unwrap();

        assert_eq!(row.0, "OPEN");
        assert_eq!(row.1, "FATAL");
        assert_eq!(row.2, 2);
        assert!(row.3.is_none());
    }
}
