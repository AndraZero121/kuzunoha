use crate::services::{
    ai::{generate_ai_digest, load_settings},
    mailer::{is_smtp_configured, send_digest_email},
};
use chrono::{DateTime, Utc};
use sqlx::SqlitePool;
use std::time::Duration;
use tokio::{sync::watch, time};
use tracing::{error, info};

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

pub async fn run_digest_scheduler(pool: SqlitePool, mut shutdown_rx: watch::Receiver<bool>) {
    info!("AI Mailer Digest scheduler aktif (pemeriksaan tiap 15 menit)");

    let mut ticker = time::interval(Duration::from_secs(900));
    ticker.set_missed_tick_behavior(time::MissedTickBehavior::Delay);

    loop {
        tokio::select! {
            _ = ticker.tick() => {}
            _ = wait_for_shutdown(&mut shutdown_rx) => {
                info!("AI Mailer Digest scheduler berhenti dengan aman");
                break;
            }
        }

        let settings = load_settings(&pool).await;
        if settings.schedule_hours <= 0 || !is_smtp_configured(&settings) {
            continue;
        }

        let latest_sent: Option<(String,)> = sqlx::query_as(
            "SELECT created_at FROM ai_digests WHERE emailed_to IS NOT NULL ORDER BY id DESC LIMIT 1",
        )
        .fetch_optional(&pool)
        .await
        .unwrap_or(None);

        let should_run = match latest_sent
            .as_ref()
            .and_then(|(ts,)| DateTime::parse_from_rfc3339(ts).ok())
        {
            Some(dt) => {
                Utc::now()
                    .signed_duration_since(dt.with_timezone(&Utc))
                    .num_hours()
                    >= settings.schedule_hours
            }
            None => true,
        };

        if !should_run {
            continue;
        }

        let window = settings.schedule_hours.clamp(1, 168);
        match generate_ai_digest(&pool, &settings, window).await {
            Ok(generated) => {
                let email_res = send_digest_email(
                    &settings,
                    &generated.title,
                    &generated.summary_markdown,
                    &generated.summary_html,
                    None,
                )
                .await;

                let (emailed_to, status, err_msg) = match email_res {
                    Ok(to) => (Some(to), "EMAILED", generated.note),
                    Err(e) => (None, "EMAIL_FAILED", Some(e)),
                };

                if let Err(db_err) = sqlx::query(
                    "INSERT INTO ai_digests
                     (window_hours, provider, model, title, summary_markdown, summary_html, emailed_to, status, error_message, created_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                )
                .bind(window)
                .bind(&generated.provider_used)
                .bind(&generated.model_used)
                .bind(&generated.title)
                .bind(&generated.summary_markdown)
                .bind(&generated.summary_html)
                .bind(&emailed_to)
                .bind(status)
                .bind(&err_msg)
                .bind(Utc::now().to_rfc3339())
                .execute(&pool)
                .await
                {
                    error!("Gagal menyimpan hasil jadwal AI digest: {:?}", db_err);
                } else {
                    info!("Scheduled AI digest diproses dengan status {}", status);
                }
            }
            Err(err) => {
                error!("Gagal menghasilkan scheduled AI digest: {}", err);
            }
        }
    }
}
