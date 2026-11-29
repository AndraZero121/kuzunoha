use crate::models::{DigestSettingsView, UpdateDigestSettingsPayload};
use chrono::{Duration as ChronoDuration, Utc};
use reqwest::Client;
use serde::Serialize;
use sqlx::SqlitePool;
use std::{collections::HashMap, env, time::Duration};
use tracing::warn;
use url::Url;

#[derive(Debug, Clone)]
pub struct ResolvedSettings {
    pub ai_provider: String,
    pub ai_base_url: String,
    pub ai_model: String,
    pub ai_language: String,
    pub ai_api_key: String,
    pub smtp_host: String,
    pub smtp_port: u16,
    pub smtp_username: String,
    pub smtp_password: String,
    pub smtp_from: String,
    pub mailer_to: String,
    pub schedule_hours: i64,
}

impl ResolvedSettings {
    pub fn to_view(&self) -> DigestSettingsView {
        DigestSettingsView {
            ai_provider: self.ai_provider.clone(),
            ai_base_url: self.ai_base_url.clone(),
            ai_model: self.ai_model.clone(),
            ai_language: self.ai_language.clone(),
            has_ai_key: !self.ai_api_key.is_empty(),
            ai_key_masked: (!self.ai_api_key.is_empty()).then(|| mask_secret(&self.ai_api_key)),
            smtp_host: self.smtp_host.clone(),
            smtp_port: self.smtp_port,
            smtp_username: self.smtp_username.clone(),
            has_smtp_password: !self.smtp_password.is_empty(),
            smtp_from: self.smtp_from.clone(),
            mailer_to: self.mailer_to.clone(),
            schedule_hours: self.schedule_hours,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct MonitorSnapshot {
    pub name: String,
    pub url: String,
    pub active: bool,
    pub total_checks: i64,
    pub up_checks: i64,
    pub uptime_pct: Option<f64>,
    pub avg_latency_ms: Option<i64>,
    pub latest_ssl_days: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct TicketSnapshot {
    pub ticket_id: String,
    pub service: String,
    pub severity: String,
    pub status: String,
    pub hit_count: i64,
    pub title: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ErrorSample {
    pub service: String,
    pub level: String,
    pub ticket_id: Option<String>,
    pub message: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct TelemetrySnapshot {
    pub window_hours: i64,
    pub generated_at: String,
    pub total_logs: i64,
    pub level_counts: HashMap<String, i64>,
    pub monitors: Vec<MonitorSnapshot>,
    pub open_tickets: Vec<TicketSnapshot>,
    pub recent_errors: Vec<ErrorSample>,
    pub discord_sent: i64,
    pub discord_failed: i64,
}

pub struct GeneratedDigest {
    pub title: String,
    pub summary_markdown: String,
    pub summary_html: String,
    pub provider_used: String,
    pub model_used: String,
    pub note: Option<String>,
}

pub fn mask_secret(secret: &str) -> String {
    let trimmed = secret.trim();
    if trimmed.len() <= 6 {
        return "••••••".to_string();
    }
    let suffix: String = trimmed
        .chars()
        .rev()
        .take(4)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    format!("••••{suffix}")
}

fn non_empty_env(name: &str) -> Option<String> {
    env::var(name)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

pub async fn load_settings(pool: &SqlitePool) -> ResolvedSettings {
    let rows: Vec<(String, String)> = sqlx::query_as("SELECT key, value FROM app_settings")
        .fetch_all(pool)
        .await
        .unwrap_or_default();
    let map: HashMap<String, String> = rows.into_iter().collect();

    let pick = |db_key: &str, env_key: &str, default_val: &str| -> String {
        map.get(db_key)
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .or_else(|| non_empty_env(env_key))
            .unwrap_or_else(|| default_val.to_string())
    };

    let ai_provider = pick("ai_provider", "AI_PROVIDER", "fallback").to_lowercase();
    let default_base = match ai_provider.as_str() {
        "gemini" => "https://generativelanguage.googleapis.com",
        "anthropic" => "https://api.anthropic.com",
        _ => "https://api.openai.com/v1",
    };
    let default_model = match ai_provider.as_str() {
        "gemini" => "gemini-2.5-flash",
        "anthropic" => "claude-3-5-haiku-latest",
        "openai" => "gpt-4o-mini",
        _ => "statistical-v1",
    };

    let ai_api_key = map
        .get("ai_api_key")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or_else(|| non_empty_env("AI_API_KEY"))
        .or_else(|| {
            if ai_provider == "gemini" {
                non_empty_env("GEMINI_API_KEY")
            } else {
                None
            }
        })
        .unwrap_or_default();

    let smtp_port = pick("smtp_port", "SMTP_PORT", "587")
        .parse::<u16>()
        .unwrap_or(587);
    let schedule_hours = pick("schedule_hours", "MAILER_SCHEDULE_HOURS", "0")
        .parse::<i64>()
        .unwrap_or(0)
        .clamp(0, 168);

    ResolvedSettings {
        ai_provider: ai_provider.clone(),
        ai_base_url: pick("ai_base_url", "AI_BASE_URL", default_base),
        ai_model: pick("ai_model", "AI_MODEL", default_model),
        ai_language: pick("ai_language", "AI_LANGUAGE", "id").to_lowercase(),
        ai_api_key,
        smtp_host: pick("smtp_host", "SMTP_HOST", ""),
        smtp_port,
        smtp_username: pick("smtp_username", "SMTP_USERNAME", ""),
        smtp_password: pick("smtp_password", "SMTP_PASSWORD", ""),
        smtp_from: pick("smtp_from", "SMTP_FROM", ""),
        mailer_to: pick("mailer_to", "MAILER_TO", ""),
        schedule_hours,
    }
}

async fn upsert_setting(pool: &SqlitePool, key: &str, value: &str) -> Result<(), sqlx::Error> {
    let now = Utc::now().to_rfc3339();
    if value.trim().is_empty() {
        sqlx::query("DELETE FROM app_settings WHERE key = ?")
            .bind(key)
            .execute(pool)
            .await?;
    } else {
        sqlx::query(
            "INSERT INTO app_settings (key, value, updated_at)
             VALUES (?, ?, ?)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        )
        .bind(key)
        .bind(value.trim())
        .bind(now)
        .execute(pool)
        .await?;
    }
    Ok(())
}

pub async fn update_settings(
    pool: &SqlitePool,
    payload: UpdateDigestSettingsPayload,
) -> Result<ResolvedSettings, String> {
    if let Some(provider) = payload.ai_provider {
        let p = provider.trim().to_lowercase();
        if !matches!(p.as_str(), "fallback" | "openai" | "gemini" | "anthropic") {
            return Err(
                "ai_provider harus salah satu dari: fallback, openai, gemini, anthropic".into(),
            );
        }
        upsert_setting(pool, "ai_provider", &p)
            .await
            .map_err(|e| e.to_string())?;
    }
    if let Some(base_url) = payload.ai_base_url {
        let trimmed = base_url.trim();
        if !trimmed.is_empty() {
            let parsed = Url::parse(trimmed).map_err(|_| {
                "ai_base_url harus berupa URL http:// atau https:// valid".to_string()
            })?;
            if !matches!(parsed.scheme(), "http" | "https") {
                return Err("ai_base_url harus memakai skema http:// atau https://".into());
            }
        }
        upsert_setting(pool, "ai_base_url", trimmed)
            .await
            .map_err(|e| e.to_string())?;
    }
    if let Some(model) = payload.ai_model {
        upsert_setting(pool, "ai_model", &model)
            .await
            .map_err(|e| e.to_string())?;
    }
    if let Some(lang) = payload.ai_language {
        let l = lang.trim().to_lowercase();
        let normalized = if l == "en" { "en" } else { "id" };
        upsert_setting(pool, "ai_language", normalized)
            .await
            .map_err(|e| e.to_string())?;
    }
    if payload.clear_ai_key == Some(true) {
        upsert_setting(pool, "ai_api_key", "")
            .await
            .map_err(|e| e.to_string())?;
    } else if let Some(key) = payload.ai_api_key
        && !key.trim().is_empty()
    {
        upsert_setting(pool, "ai_api_key", &key)
            .await
            .map_err(|e| e.to_string())?;
    }
    if let Some(host) = payload.smtp_host {
        upsert_setting(pool, "smtp_host", &host)
            .await
            .map_err(|e| e.to_string())?;
    }
    if let Some(port) = payload.smtp_port {
        if port == 0 {
            return Err("smtp_port harus lebih dari 0".into());
        }
        upsert_setting(pool, "smtp_port", &port.to_string())
            .await
            .map_err(|e| e.to_string())?;
    }
    if let Some(user) = payload.smtp_username {
        upsert_setting(pool, "smtp_username", &user)
            .await
            .map_err(|e| e.to_string())?;
    }
    if payload.clear_smtp_password == Some(true) {
        upsert_setting(pool, "smtp_password", "")
            .await
            .map_err(|e| e.to_string())?;
    } else if let Some(pass) = payload.smtp_password
        && !pass.trim().is_empty()
    {
        upsert_setting(pool, "smtp_password", &pass)
            .await
            .map_err(|e| e.to_string())?;
    }
    if let Some(from) = payload.smtp_from {
        upsert_setting(pool, "smtp_from", &from)
            .await
            .map_err(|e| e.to_string())?;
    }
    if let Some(to) = payload.mailer_to {
        upsert_setting(pool, "mailer_to", &to)
            .await
            .map_err(|e| e.to_string())?;
    }
    if let Some(hours) = payload.schedule_hours {
        let clamped = hours.clamp(0, 168);
        upsert_setting(pool, "schedule_hours", &clamped.to_string())
            .await
            .map_err(|e| e.to_string())?;
    }

    Ok(load_settings(pool).await)
}

pub async fn build_telemetry_snapshot(
    pool: &SqlitePool,
    window_hours: i64,
) -> Result<TelemetrySnapshot, sqlx::Error> {
    let clamped_hours = window_hours.clamp(1, 168);
    let now = Utc::now();
    let cutoff = (now - ChronoDuration::hours(clamped_hours)).to_rfc3339();

    let level_rows: Vec<(String, i64)> =
        sqlx::query_as("SELECT level, COUNT(*) FROM logs WHERE created_at >= ? GROUP BY level")
            .bind(&cutoff)
            .fetch_all(pool)
            .await?;

    let mut total_logs = 0i64;
    let mut level_counts = HashMap::new();
    for (lvl, cnt) in level_rows {
        total_logs += cnt;
        level_counts.insert(lvl, cnt);
    }

    let monitor_rows: Vec<(i64, String, String, bool)> =
        sqlx::query_as("SELECT id, name, url, active FROM monitors ORDER BY id ASC")
            .fetch_all(pool)
            .await?;

    let mut monitors = Vec::with_capacity(monitor_rows.len());
    for (id, name, url, active) in monitor_rows {
        let stats: (i64, i64, Option<f64>) = sqlx::query_as(
            "SELECT COUNT(*), COALESCE(SUM(CASE WHEN is_up = 1 THEN 1 ELSE 0 END), 0), AVG(latency_ms)
             FROM uptime_checks
             WHERE monitor_id = ? AND checked_at >= ?",
        )
        .bind(id)
        .bind(&cutoff)
        .fetch_one(pool)
        .await?;

        let latest_ssl: Option<(Option<i64>,)> = sqlx::query_as(
            "SELECT ssl_days_remaining FROM uptime_checks WHERE monitor_id = ? ORDER BY id DESC LIMIT 1",
        )
        .bind(id)
        .fetch_optional(pool)
        .await?;

        let uptime_pct = if stats.0 > 0 {
            Some(((stats.1 as f64 / stats.0 as f64) * 10000.0).round() / 100.0)
        } else {
            None
        };

        monitors.push(MonitorSnapshot {
            name,
            url,
            active,
            total_checks: stats.0,
            up_checks: stats.1,
            uptime_pct,
            avg_latency_ms: stats.2.map(|v| v.round() as i64),
            latest_ssl_days: latest_ssl.and_then(|r| r.0),
        });
    }

    let ticket_rows: Vec<(String, String, String, String, i64, String)> = sqlx::query_as(
        "SELECT ticket_id, service, severity, status, hit_count, title
         FROM tickets
         WHERE status != 'RESOLVED' OR updated_at >= ?
         ORDER BY CASE status WHEN 'OPEN' THEN 0 WHEN 'ACKNOWLEDGED' THEN 1 ELSE 2 END, hit_count DESC, updated_at DESC
         LIMIT 15",
    )
    .bind(&cutoff)
    .fetch_all(pool)
    .await?;

    let open_tickets = ticket_rows
        .into_iter()
        .map(
            |(ticket_id, service, severity, status, hit_count, title)| TicketSnapshot {
                ticket_id,
                service,
                severity,
                status,
                hit_count,
                title,
            },
        )
        .collect();

    let err_rows: Vec<(String, String, Option<String>, String, String)> = sqlx::query_as(
        "SELECT service, level, ticket_id, message, created_at
         FROM logs
         WHERE created_at >= ? AND level IN ('ERROR', 'FATAL', 'WARN')
         ORDER BY id DESC
         LIMIT 15",
    )
    .bind(&cutoff)
    .fetch_all(pool)
    .await?;

    let recent_errors = err_rows
        .into_iter()
        .map(
            |(service, level, ticket_id, message, created_at)| ErrorSample {
                service,
                level,
                ticket_id,
                message: message.chars().take(220).collect(),
                created_at,
            },
        )
        .collect();

    let notif_counts: (i64, i64) = sqlx::query_as(
        "SELECT
            COALESCE(SUM(CASE WHEN status = 'SENT' THEN 1 ELSE 0 END), 0),
            COALESCE(SUM(CASE WHEN status != 'SENT' THEN 1 ELSE 0 END), 0)
         FROM notification_deliveries
         WHERE delivered_at >= ?",
    )
    .bind(&cutoff)
    .fetch_one(pool)
    .await?;

    Ok(TelemetrySnapshot {
        window_hours: clamped_hours,
        generated_at: now.to_rfc3339(),
        total_logs,
        level_counts,
        monitors,
        open_tickets,
        recent_errors,
        discord_sent: notif_counts.0,
        discord_failed: notif_counts.1,
    })
}

async fn call_openai_compatible(
    client: &Client,
    settings: &ResolvedSettings,
    system_prompt: &str,
    user_prompt: &str,
) -> Result<String, String> {
    let base = settings.ai_base_url.trim_end_matches('/');
    let endpoint = format!("{base}/chat/completions");

    let mut req = client.post(endpoint).json(&serde_json::json!({
        "model": settings.ai_model,
        "temperature": 0.2,
        "messages": [
            { "role": "system", "content": system_prompt },
            { "role": "user", "content": user_prompt }
        ]
    }));

    if !settings.ai_api_key.is_empty() {
        req = req.bearer_auth(&settings.ai_api_key);
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("Request AI gagal: {e}"))?;

    if !resp.status().is_success() {
        let code = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("OpenAI-compatible API HTTP {code}: {body}"));
    }

    let json: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Gagal parsing respons JSON AI: {e}"))?;

    json.pointer("/choices/0/message/content")
        .and_then(serde_json::Value::as_str)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Respons AI tidak berisi teks summary".to_string())
}

async fn call_gemini(
    client: &Client,
    settings: &ResolvedSettings,
    system_prompt: &str,
    user_prompt: &str,
) -> Result<String, String> {
    if settings.ai_api_key.is_empty() {
        return Err("AI_API_KEY / GEMINI_API_KEY belum dikonfigurasi".into());
    }
    let base = settings.ai_base_url.trim_end_matches('/');
    let endpoint = format!(
        "{base}/v1beta/models/{}:generateContent",
        settings.ai_model.trim()
    );

    let resp = client
        .post(endpoint)
        .header("x-goog-api-key", &settings.ai_api_key)
        .json(&serde_json::json!({
            "systemInstruction": {
                "parts": [{ "text": system_prompt }]
            },
            "contents": [
                { "role": "user", "parts": [{ "text": user_prompt }] }
            ],
            "generationConfig": {
                "temperature": 0.2
            }
        }))
        .send()
        .await
        .map_err(|e| format!("Request Gemini gagal: {e}"))?;

    if !resp.status().is_success() {
        let code = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("Gemini API HTTP {code}: {body}"));
    }

    let json: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Gagal parsing respons Gemini: {e}"))?;

    let text = json
        .pointer("/candidates/0/content/parts")
        .and_then(serde_json::Value::as_array)
        .map(|parts| {
            parts
                .iter()
                .filter_map(|p| p.get("text").and_then(serde_json::Value::as_str))
                .collect::<Vec<_>>()
                .join("\n")
        })
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Respons Gemini kosong".to_string())?;

    Ok(text)
}

async fn call_anthropic(
    client: &Client,
    settings: &ResolvedSettings,
    system_prompt: &str,
    user_prompt: &str,
) -> Result<String, String> {
    if settings.ai_api_key.is_empty() {
        return Err("AI_API_KEY untuk Anthropic belum dikonfigurasi".into());
    }
    let base = settings.ai_base_url.trim_end_matches('/');
    let endpoint = format!("{base}/v1/messages");

    let resp = client
        .post(endpoint)
        .header("x-api-key", &settings.ai_api_key)
        .header("anthropic-version", "2023-06-01")
        .json(&serde_json::json!({
            "model": settings.ai_model,
            "max_tokens": 1400,
            "system": system_prompt,
            "messages": [
                { "role": "user", "content": user_prompt }
            ]
        }))
        .send()
        .await
        .map_err(|e| format!("Request Anthropic gagal: {e}"))?;

    if !resp.status().is_success() {
        let code = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("Anthropic API HTTP {code}: {body}"));
    }

    let json: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Gagal parsing respons Anthropic: {e}"))?;

    let text = json
        .pointer("/content")
        .and_then(serde_json::Value::as_array)
        .map(|blocks| {
            blocks
                .iter()
                .filter_map(|b| b.get("text").and_then(serde_json::Value::as_str))
                .collect::<Vec<_>>()
                .join("\n")
        })
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Respons Anthropic kosong".to_string())?;

    Ok(text)
}

pub fn build_statistical_fallback_markdown(snapshot: &TelemetrySnapshot, language: &str) -> String {
    let errors = *snapshot.level_counts.get("ERROR").unwrap_or(&0)
        + *snapshot.level_counts.get("FATAL").unwrap_or(&0);
    let warns = *snapshot.level_counts.get("WARN").unwrap_or(&0);

    let is_en = language == "en";
    let mut lines = Vec::new();

    if is_en {
        lines.push(format!(
            "## Executive Telemetry Digest (Last {}h)",
            snapshot.window_hours
        ));
        lines.push(format!(
            "- **Log Volume**: {} total events (`{} ERROR/FATAL`, `{} WARN`)",
            snapshot.total_logs, errors, warns
        ));
        lines.push(format!(
            "- **Active Incident Tickets**: {}",
            snapshot
                .open_tickets
                .iter()
                .filter(|t| t.status != "RESOLVED")
                .count()
        ));
        lines.push(format!(
            "- **Discord Deliveries**: {} sent, {} failed",
            snapshot.discord_sent, snapshot.discord_failed
        ));
    } else {
        lines.push(format!(
            "## Ringkasan Telemetri Eksekutif ({} Jam Terakhir)",
            snapshot.window_hours
        ));
        lines.push(format!(
            "- **Volume Log**: {} total log (`{} ERROR/FATAL`, `{} WARN`)",
            snapshot.total_logs, errors, warns
        ));
        lines.push(format!(
            "- **Ticket Insiden Aktif**: {}",
            snapshot
                .open_tickets
                .iter()
                .filter(|t| t.status != "RESOLVED")
                .count()
        ));
        lines.push(format!(
            "- **Notifikasi Discord**: {} terkirim, {} gagal",
            snapshot.discord_sent, snapshot.discord_failed
        ));
    }

    lines.push(String::new());
    lines.push(if is_en {
        "### Uptime & SSL Health".to_string()
    } else {
        "### Status Uptime & Sertifikat SSL".to_string()
    });

    if snapshot.monitors.is_empty() {
        lines.push(if is_en {
            "- No monitors configured yet.".to_string()
        } else {
            "- Belum ada target monitor yang dikonfigurasi.".to_string()
        });
    } else {
        for m in &snapshot.monitors {
            let up = m
                .uptime_pct
                .map(|p| format!("{p:.2}%"))
                .unwrap_or_else(|| "N/A".into());
            let lat = m
                .avg_latency_ms
                .map(|l| format!("{l}ms"))
                .unwrap_or_else(|| "-".into());
            let ssl = match m.latest_ssl_days {
                Some(d) if d <= 14 => format!(" | SSL WARNING: {d}d"),
                Some(d) => format!(" | SSL: {d}d"),
                None => String::new(),
            };
            lines.push(format!(
                "- **{}** (`{}`) — Uptime: `{}` · Avg Latency: `{}`{}",
                m.name, m.url, up, lat, ssl
            ));
        }
    }

    lines.push(String::new());
    lines.push(if is_en {
        "### Top Incident Tickets & Errors".to_string()
    } else {
        "### Ticket Insiden & Error Teratas".to_string()
    });

    if snapshot.open_tickets.is_empty() {
        lines.push(if is_en {
            "- No incident tickets recorded in this window.".to_string()
        } else {
            "- Tidak ada ticket insiden tercatat pada jendela waktu ini.".to_string()
        });
    } else {
        for t in &snapshot.open_tickets {
            lines.push(format!(
                "- `{}` [{} · {} · hits: {}] **{}** — {}",
                t.ticket_id, t.status, t.severity, t.hit_count, t.service, t.title
            ));
        }
    }

    lines.push(String::new());
    lines.push(if is_en {
        "### Recommended Actions".to_string()
    } else {
        "### Rekomendasi Tindak Lanjut".to_string()
    });

    let mut had_action = false;
    for t in snapshot
        .open_tickets
        .iter()
        .filter(|t| t.status != "RESOLVED")
        .take(3)
    {
        had_action = true;
        lines.push(if is_en {
            format!(
                "- Investigate ticket `{}` on `{}` ({} hits) and update status once mitigated.",
                t.ticket_id, t.service, t.hit_count
            )
        } else {
            format!(
                "- Investigasi ticket `{}` pada service `{}` ({} hit) dan perbarui status setelah mitigasi.",
                t.ticket_id, t.service, t.hit_count
            )
        });
    }
    for m in snapshot
        .monitors
        .iter()
        .filter(|m| m.latest_ssl_days.is_some_and(|d| d <= 14))
    {
        had_action = true;
        lines.push(if is_en {
            format!("- Renew TLS certificate for **{}** (`{}`).", m.name, m.url)
        } else {
            format!(
                "- Segera perbarui sertifikat TLS untuk **{}** (`{}`).",
                m.name, m.url
            )
        });
    }
    if !had_action {
        lines.push(if is_en {
            "- All monitored targets and error tickets appear nominal.".to_string()
        } else {
            "- Seluruh target monitor dan antrean ticket saat ini dalam kondisi terkendali."
                .to_string()
        });
    }

    lines.join("\n")
}

pub fn escape_html(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(ch),
        }
    }
    out
}

fn format_inline_safe_html(line: &str) -> String {
    let escaped = escape_html(line);
    let mut out = String::with_capacity(escaped.len());
    let chars: Vec<char> = escaped.chars().collect();
    let mut i = 0;

    while i < chars.len() {
        if chars[i] == '`'
            && let Some(end_rel) = chars[i + 1..].iter().position(|&c| c == '`')
        {
            let inner: String = chars[i + 1..i + 1 + end_rel].iter().collect();
            out.push_str("<code style=\"background:#f4f4f5;padding:2px 5px;border-radius:4px;font-family:monospace;font-size:12px;\">");
            out.push_str(&inner);
            out.push_str("</code>");
            i += end_rel + 2;
            continue;
        }
        if i + 1 < chars.len()
            && chars[i] == '*'
            && chars[i + 1] == '*'
            && let Some(end_rel) = chars[i + 2..]
                .windows(2)
                .position(|w| w[0] == '*' && w[1] == '*')
        {
            let inner: String = chars[i + 2..i + 2 + end_rel].iter().collect();
            out.push_str("<strong>");
            out.push_str(&inner);
            out.push_str("</strong>");
            i += end_rel + 4;
            continue;
        }
        out.push(chars[i]);
        i += 1;
    }

    out
}

/// Convert Markdown digest into XSS-safe inline-styled HTML for SMTP delivery.
pub fn render_markdown_to_email_html(title: &str, markdown: &str) -> String {
    let mut body = String::new();
    let mut in_list = false;

    for raw_line in markdown.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            if in_list {
                body.push_str("</ul>");
                in_list = false;
            }
            continue;
        }

        if let Some(rest) = line.strip_prefix("### ") {
            if in_list {
                body.push_str("</ul>");
                in_list = false;
            }
            body.push_str("<h3 style=\"margin:18px 0 8px;font-size:15px;color:#18181b;\">");
            body.push_str(&format_inline_safe_html(rest));
            body.push_str("</h3>");
        } else if let Some(rest) = line.strip_prefix("## ") {
            if in_list {
                body.push_str("</ul>");
                in_list = false;
            }
            body.push_str("<h2 style=\"margin:20px 0 10px;font-size:17px;color:#09090b;\">");
            body.push_str(&format_inline_safe_html(rest));
            body.push_str("</h2>");
        } else if let Some(rest) = line.strip_prefix("# ") {
            if in_list {
                body.push_str("</ul>");
                in_list = false;
            }
            body.push_str("<h2 style=\"margin:20px 0 10px;font-size:18px;color:#09090b;\">");
            body.push_str(&format_inline_safe_html(rest));
            body.push_str("</h2>");
        } else if let Some(item) = line.strip_prefix("- ").or_else(|| line.strip_prefix("* ")) {
            if !in_list {
                body.push_str("<ul style=\"margin:8px 0 14px;padding-left:20px;color:#27272a;\">");
                in_list = true;
            }
            body.push_str("<li style=\"margin:6px 0;line-height:1.5;\">");
            body.push_str(&format_inline_safe_html(item));
            body.push_str("</li>");
        } else {
            if in_list {
                body.push_str("</ul>");
                in_list = false;
            }
            body.push_str("<p style=\"margin:8px 0;line-height:1.55;color:#27272a;\">");
            body.push_str(&format_inline_safe_html(line));
            body.push_str("</p>");
        }
    }

    if in_list {
        body.push_str("</ul>");
    }

    format!(
        "<!doctype html><html><body style=\"font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f4f4f5;padding:24px;margin:0;\"><div style=\"max-width:680px;margin:0 auto;background:#ffffff;border:1px solid #e4e4e7;border-radius:10px;padding:24px;\"><div style=\"border-bottom:1px solid #e4e4e7;padding-bottom:12px;margin-bottom:16px;\"><strong style=\"font-size:16px;color:#09090b;\">{safe_title}</strong></div>{body}<div style=\"border-top:1px solid #e4e4e7;margin-top:20px;padding-top:12px;font-size:12px;color:#71717a;\">Kuzunoha Self-Hosted Telemetry · v{version}</div></div></body></html>",
        safe_title = escape_html(title),
        version = env!("CARGO_PKG_VERSION")
    )
}

pub async fn generate_ai_digest(
    pool: &SqlitePool,
    settings: &ResolvedSettings,
    window_hours: i64,
) -> Result<GeneratedDigest, String> {
    let snapshot = build_telemetry_snapshot(pool, window_hours)
        .await
        .map_err(|e| format!("Gagal mengagregasi data telemetri: {e}"))?;

    let is_en = settings.ai_language == "en";
    let title = if is_en {
        format!(
            "Kuzunoha Telemetry Digest ({}h · {})",
            snapshot.window_hours,
            Utc::now().format("%Y-%m-%d %H:%M UTC")
        )
    } else {
        format!(
            "Resume Telemetri Kuzunoha ({} Jam · {})",
            snapshot.window_hours,
            Utc::now().format("%Y-%m-%d %H:%M UTC")
        )
    };

    if settings.ai_provider == "fallback" {
        let md = build_statistical_fallback_markdown(&snapshot, &settings.ai_language);
        let html = render_markdown_to_email_html(&title, &md);
        return Ok(GeneratedDigest {
            title,
            summary_markdown: md,
            summary_html: html,
            provider_used: "fallback".into(),
            model_used: "statistical-v1".into(),
            note: None,
        });
    }

    let snapshot_json = serde_json::to_string_pretty(&snapshot)
        .map_err(|e| format!("Gagal serialisasi snapshot telemetri: {e}"))?;

    let system_prompt = if is_en {
        "You are an SRE telemetry analyst for Kuzunoha. Summarize the JSON snapshot strictly from observed facts without inventing metrics or root causes. Write concise Markdown with headings: Executive Overview, Uptime & SSL Health, Open Incident Tickets (cite Ticket IDs), and Concrete Action Items."
    } else {
        "Anda adalah analis SRE untuk platform telemetri Kuzunoha. Rangkum snapshot JSON telemetri secara akurat hanya berdasarkan fakta yang ada tanpa mengarang angka. Tulis dalam format Markdown ringkas dengan bagian: Ringkasan Eksekutif, Status Uptime & SSL, Ticket Insiden Aktif (cantumkan Ticket ID), dan Rekomendasi Tindak Lanjut."
    };

    let user_prompt = format!("Telemetry snapshot:\n```json\n{snapshot_json}\n```");
    crate::workers::uptime_poller::ensure_rustls_provider();
    let mut client_builder = Client::builder().timeout(Duration::from_secs(30));
    if crate::workers::uptime_poller::is_loopback_url(&settings.ai_base_url) {
        client_builder = client_builder.no_proxy();
    }
    let client = client_builder
        .build()
        .map_err(|e| format!("Gagal membuat AI HTTP client: {e}"))?;

    let ai_result = match settings.ai_provider.as_str() {
        "openai" => call_openai_compatible(&client, settings, system_prompt, &user_prompt).await,
        "gemini" => call_gemini(&client, settings, system_prompt, &user_prompt).await,
        "anthropic" => call_anthropic(&client, settings, system_prompt, &user_prompt).await,
        other => Err(format!("Provider AI tidak dikenal: {other}")),
    };

    match ai_result {
        Ok(md) => {
            let html = render_markdown_to_email_html(&title, &md);
            Ok(GeneratedDigest {
                title,
                summary_markdown: md,
                summary_html: html,
                provider_used: settings.ai_provider.clone(),
                model_used: settings.ai_model.clone(),
                note: None,
            })
        }
        Err(err) => {
            warn!(
                "AI summarization gagal ({}), beralih ke fallback statistik",
                err
            );
            let md = build_statistical_fallback_markdown(&snapshot, &settings.ai_language);
            let html = render_markdown_to_email_html(&title, &md);
            Ok(GeneratedDigest {
                title,
                summary_markdown: md,
                summary_html: html,
                provider_used: "fallback".into(),
                model_used: "statistical-v1".into(),
                note: Some(format!(
                    "AI provider ({}) gagal, menggunakan fallback statistik: {}",
                    settings.ai_provider, err
                )),
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{Json, Router, routing::post};
    use sqlx::sqlite::SqlitePoolOptions;
    use tokio::net::TcpListener;

    async fn setup_digest_db() -> SqlitePool {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();

        sqlx::query("CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)").execute(&pool).await.unwrap();
        sqlx::query("CREATE TABLE logs (id INTEGER PRIMARY KEY AUTOINCREMENT, service TEXT NOT NULL, level TEXT NOT NULL, message TEXT NOT NULL, metadata TEXT, ticket_id TEXT, trace_id TEXT, environment TEXT, host TEXT, created_at TEXT NOT NULL)").execute(&pool).await.unwrap();
        sqlx::query("CREATE TABLE tickets (ticket_id TEXT PRIMARY KEY, title TEXT NOT NULL, service TEXT NOT NULL, severity TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'OPEN', environment TEXT, hit_count INTEGER NOT NULL DEFAULT 1, notes TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, resolved_at TEXT)").execute(&pool).await.unwrap();
        sqlx::query("CREATE TABLE monitors (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, url TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1)").execute(&pool).await.unwrap();
        sqlx::query("CREATE TABLE uptime_checks (id INTEGER PRIMARY KEY AUTOINCREMENT, monitor_id INTEGER NOT NULL, is_up INTEGER NOT NULL, status_code INTEGER NOT NULL, latency_ms INTEGER NOT NULL, ssl_days_remaining INTEGER, error_message TEXT, checked_at TEXT NOT NULL)").execute(&pool).await.unwrap();
        sqlx::query("CREATE TABLE notification_deliveries (id INTEGER PRIMARY KEY AUTOINCREMENT, channel_id INTEGER, channel_name TEXT NOT NULL, event_type TEXT NOT NULL, summary TEXT NOT NULL, status TEXT NOT NULL, response_code INTEGER, error_message TEXT, delivered_at TEXT NOT NULL)").execute(&pool).await.unwrap();

        pool
    }

    #[test]
    fn email_html_renderer_escapes_script_tags_and_preserves_markdown() {
        let html = render_markdown_to_email_html(
            "Digest <script>alert(1)</script>",
            "## Summary\n- Ticket `KZN-1` with <img onerror=alert(1)> and **bold** text",
        );

        assert!(!html.contains("<script>alert(1)</script>"));
        assert!(html.contains("&lt;script&gt;alert(1)&lt;/script&gt;"));
        assert!(!html.contains("<img onerror"));
        assert!(html.contains("<strong>bold</strong>"));
        assert!(html.contains("<code"));
    }

    #[tokio::test]
    async fn ai_digest_calls_openai_mock_and_falls_back_cleanly_on_error() {
        let pool = setup_digest_db().await;
        let now = Utc::now().to_rfc3339();
        sqlx::query(
            "INSERT INTO tickets (ticket_id, title, service, severity, status, created_at, updated_at)
             VALUES ('KZN-20261129-ABC123', 'DB outage', 'api', 'FATAL', 'OPEN', ?, ?)",
        )
        .bind(&now)
        .bind(&now)
        .execute(&pool)
        .await
        .unwrap();

        let app = Router::new().route(
            "/v1/chat/completions",
            post(|| async {
                Json(serde_json::json!({
                    "choices": [{
                        "message": { "content": "## Ringkasan AI\n- Ticket `KZN-20261129-ABC123` butuh perhatian." }
                    }]
                }))
            }),
        );
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, app).await.unwrap();
        });

        let mut settings = load_settings(&pool).await;
        settings.ai_provider = "openai".into();
        settings.ai_base_url = format!("http://{addr}/v1");
        settings.ai_model = "gpt-4o-mini".into();

        let digest = generate_ai_digest(&pool, &settings, 24).await.unwrap();
        assert_eq!(digest.provider_used, "openai");
        assert!(digest.summary_markdown.contains("KZN-20261129-ABC123"));
        assert!(digest.note.is_none());

        // Uji fallback otomatis jika provider mengembalikan error/unreachable
        settings.ai_provider = "gemini".into();
        settings.ai_api_key.clear();
        let fallback_digest = generate_ai_digest(&pool, &settings, 24).await.unwrap();
        assert_eq!(fallback_digest.provider_used, "fallback");
        assert!(
            fallback_digest
                .summary_markdown
                .contains("KZN-20261129-ABC123")
        );
        assert!(fallback_digest.note.is_some());
    }
}
