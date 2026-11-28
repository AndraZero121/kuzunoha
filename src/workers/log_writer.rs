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

async fn flush_batch(pool: &SqlitePool, buffer: &mut Vec<StoredLog>) {
    if buffer.is_empty() {
        return;
    }

    let count = buffer.len();
    let mut query_builder: QueryBuilder<Sqlite> =
        QueryBuilder::new("INSERT INTO logs (service, level, message, metadata, created_at) ");

    query_builder.push_values(buffer.drain(..), |mut b, log| {
        b.push_bind(log.service)
            .push_bind(log.level)
            .push_bind(log.message)
            .push_bind(log.metadata)
            .push_bind(log.timestamp.to_rfc3339());
    });

    if let Err(err) = query_builder.build().execute(pool).await {
        error!("Gagal melakukan batch insert {} log: {:?}", count, err);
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
                created_at TEXT NOT NULL
            )",
        )
        .execute(&pool)
        .await
        .unwrap();

        pool
    }

    #[tokio::test]
    async fn flushes_remaining_logs_and_exits_when_sender_drops() {
        let pool = setup_logs_db().await;
        let (tx, rx) = mpsc::channel(16);

        let handle = tokio::spawn(run_log_writer(pool.clone(), rx));

        for i in 0..5 {
            tx.send(StoredLog {
                service: "auth".into(),
                level: "INFO".into(),
                message: format!("event {}", i),
                metadata: Some(r#"{"ok":true}"#.into()),
                timestamp: Utc::now(),
            })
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
            tx.send(StoredLog {
                service: "api".into(),
                level: "WARN".into(),
                message: format!("msg {}", i),
                metadata: None,
                timestamp: Utc::now(),
            })
            .await
            .unwrap();
        }

        // Beri waktu singkat untuk flush batch tanpa menunggu interval 500ms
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
}
