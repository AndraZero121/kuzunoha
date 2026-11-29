use crate::models::IngestLogPayload;
use reqwest::Client;
use serde_json::Value;
use std::{
    env,
    fs::File,
    io::{BufRead, BufReader, Seek, SeekFrom},
    path::PathBuf,
    process::ExitCode,
    time::Duration,
};
use tokio::io::AsyncBufReadExt;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TailOptions {
    pub file: Option<PathBuf>,
    pub service: String,
    pub environment: Option<String>,
    pub host: Option<String>,
    pub url: String,
    pub api_key: Option<String>,
    pub level_override: Option<String>,
    pub from_beginning: bool,
}

impl Default for TailOptions {
    fn default() -> Self {
        Self {
            file: None,
            service: "cli-tail".to_string(),
            environment: None,
            host: None,
            url: "http://127.0.0.1:8080".to_string(),
            api_key: None,
            level_override: None,
            from_beginning: false,
        }
    }
}

fn infer_level_from_line(line: &str) -> &'static str {
    let upper = line.to_ascii_uppercase();
    let has_token = |tok: &str| {
        upper
            .split(|c: char| !c.is_ascii_alphanumeric())
            .any(|word| word == tok)
    };

    if has_token("FATAL") || has_token("CRITICAL") || has_token("PANIC") {
        "FATAL"
    } else if has_token("ERROR") || has_token("ERR") {
        "ERROR"
    } else if has_token("WARN") || has_token("WARNING") {
        "WARN"
    } else if has_token("DEBUG") {
        "DEBUG"
    } else if has_token("TRACE") {
        "TRACE"
    } else {
        "INFO"
    }
}

fn extract_kv_token(line: &str, key: &str) -> Option<String> {
    for part in line.split_whitespace() {
        let cleaned = part.trim_matches(|c: char| c == ',' || c == ';' || c == '"' || c == '\'');
        if let Some(val) = cleaned.strip_prefix(key) {
            let trimmed = val.trim_matches(|c: char| c == '"' || c == '\'' || c == ',');
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

fn opt_str_field(obj: &serde_json::Map<String, Value>, key: &str) -> Option<String> {
    obj.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

/// Parse a raw JSON or plain-text log line into an `IngestLogPayload`.
pub fn parse_log_line(
    raw: &str,
    opts: &TailOptions,
    fallback_host: Option<&str>,
) -> Option<IngestLogPayload> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }

    if trimmed.starts_with('{')
        && let Ok(Value::Object(obj)) = serde_json::from_str::<Value>(trimmed)
    {
        let service = opt_str_field(&obj, "service").unwrap_or_else(|| opts.service.clone());
        let level = opts
            .level_override
            .clone()
            .or_else(|| opt_str_field(&obj, "level").map(|s| s.to_uppercase()))
            .unwrap_or_else(|| infer_level_from_line(trimmed).to_string());
        let message = opt_str_field(&obj, "message")
            .or_else(|| opt_str_field(&obj, "msg"))
            .unwrap_or_else(|| trimmed.to_string());

        let ticket_id = opt_str_field(&obj, "ticket_id");
        let trace_id =
            opt_str_field(&obj, "trace_id").or_else(|| opt_str_field(&obj, "request_id"));
        let environment = opt_str_field(&obj, "environment")
            .or_else(|| opt_str_field(&obj, "env"))
            .or_else(|| opts.environment.clone());
        let host = opt_str_field(&obj, "host")
            .or_else(|| opts.host.clone())
            .or_else(|| fallback_host.map(str::to_string));

        let metadata = obj.get("metadata").cloned().or(Some(Value::Object(obj)));

        return Some(IngestLogPayload {
            service,
            level,
            message,
            metadata,
            ticket_id,
            trace_id,
            environment,
            host,
        });
    }

    let level = opts
        .level_override
        .clone()
        .unwrap_or_else(|| infer_level_from_line(trimmed).to_string());

    Some(IngestLogPayload {
        service: opts.service.clone(),
        level,
        message: trimmed.to_string(),
        metadata: None,
        ticket_id: extract_kv_token(trimmed, "ticket_id="),
        trace_id: extract_kv_token(trimmed, "trace_id=")
            .or_else(|| extract_kv_token(trimmed, "request_id=")),
        environment: opts.environment.clone(),
        host: opts
            .host
            .clone()
            .or_else(|| fallback_host.map(str::to_string)),
    })
}

async fn send_payload(
    client: &Client,
    endpoint: &str,
    api_key: &str,
    payload: &IngestLogPayload,
) -> Result<(), String> {
    let resp = client
        .post(endpoint)
        .header("x-api-key", api_key)
        .json(payload)
        .send()
        .await
        .map_err(|e| format!("Koneksi gagal: {e}"))?;

    if !resp.status().is_success() {
        let code = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("HTTP {code}: {body}"));
    }
    Ok(())
}

fn resolve_default_host() -> Option<String> {
    env::var("HOSTNAME")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

pub async fn run_tail(opts: TailOptions) -> ExitCode {
    dotenvy::dotenv().ok();
    crate::workers::uptime_poller::ensure_rustls_provider();

    let api_key = opts
        .api_key
        .clone()
        .or_else(|| {
            env::var("INGEST_API_KEY")
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        })
        .unwrap_or_else(|| "dev-secret-key".to_string());

    let endpoint = format!("{}/api/v1/ingest", opts.url.trim_end_matches('/'));
    let client = Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(10))
        .build()
        .expect("Gagal membuat HTTP client untuk tail");

    let fallback_host = resolve_default_host();

    match opts.file.as_ref() {
        None => {
            eprintln!(
                "Streaming stdin -> {} (service: {})",
                endpoint, opts.service
            );
            let mut lines = tokio::io::BufReader::new(tokio::io::stdin()).lines();
            let mut sent = 0usize;
            loop {
                tokio::select! {
                    _ = tokio::signal::ctrl_c() => {
                        eprintln!("Berhenti setelah mengirim {sent} log.");
                        return ExitCode::SUCCESS;
                    }
                    line_res = lines.next_line() => {
                        match line_res {
                            Ok(Some(line)) => {
                                if let Some(payload) = parse_log_line(&line, &opts, fallback_host.as_deref()) {
                                    match send_payload(&client, &endpoint, &api_key, &payload).await {
                                        Ok(()) => sent += 1,
                                        Err(err) => eprintln!("Gagal kirim log: {err}"),
                                    }
                                }
                            }
                            Ok(None) => {
                                eprintln!("EOF tercapai setelah mengirim {sent} log.");
                                return ExitCode::SUCCESS;
                            }
                            Err(err) => {
                                eprintln!("Gagal membaca stdin: {err}");
                                return ExitCode::FAILURE;
                            }
                        }
                    }
                }
            }
        }
        Some(path) => {
            eprintln!(
                "Tailing {} -> {} (service: {})",
                path.display(),
                endpoint,
                opts.service
            );

            let mut file = match File::open(path) {
                Ok(f) => f,
                Err(err) => {
                    eprintln!("Gagal membuka {}: {err}", path.display());
                    return ExitCode::FAILURE;
                }
            };

            let mut offset = if opts.from_beginning {
                0u64
            } else {
                file.seek(SeekFrom::End(0)).unwrap_or(0)
            };

            let mut sent = 0usize;
            let mut tick = tokio::time::interval(Duration::from_millis(250));
            tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);

            loop {
                tokio::select! {
                    _ = tokio::signal::ctrl_c() => {
                        eprintln!("Berhenti tailing setelah mengirim {sent} log.");
                        return ExitCode::SUCCESS;
                    }
                    _ = tick.tick() => {
                        if let Ok(meta) = std::fs::metadata(path) {
                            let len = meta.len();
                            if len < offset {
                                // File mengalami rotasi atau truncate; buka ulang dari awal
                                if let Ok(reopened) = File::open(path) {
                                    file = reopened;
                                    offset = 0;
                                }
                            }
                        }

                        if file.seek(SeekFrom::Start(offset)).is_ok() {
                            let mut reader = BufReader::new(&file);
                            let mut line = String::new();
                            while let Ok(read) = reader.read_line(&mut line) {
                                if read == 0 {
                                    break;
                                }
                                offset += read as u64;
                                if let Some(payload) = parse_log_line(&line, &opts, fallback_host.as_deref()) {
                                    match send_payload(&client, &endpoint, &api_key, &payload).await {
                                        Ok(()) => sent += 1,
                                        Err(err) => eprintln!("Gagal kirim log: {err}"),
                                    }
                                }
                                line.clear();
                            }
                        }
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_plain_text_log_and_infers_severity_and_tokens() {
        let opts = TailOptions {
            service: "worker-pay".into(),
            environment: Some("staging".into()),
            ..TailOptions::default()
        };

        let payload = parse_log_line(
            "2026-11-29T10:00:00Z [ERROR] trace_id=req-42 ticket_id=KZN-20261129-010203 DB pool exhausted",
            &opts,
            Some("vm-1"),
        )
        .expect("should parse line");

        assert_eq!(payload.service, "worker-pay");
        assert_eq!(payload.level, "ERROR");
        assert_eq!(payload.trace_id.as_deref(), Some("req-42"));
        assert_eq!(payload.ticket_id.as_deref(), Some("KZN-20261129-010203"));
        assert_eq!(payload.environment.as_deref(), Some("staging"));
        assert_eq!(payload.host.as_deref(), Some("vm-1"));
    }

    #[test]
    fn parses_structured_json_log_preserving_fields() {
        let opts = TailOptions::default();
        let raw = r#"{"service":"auth","level":"warn","message":"Slow JWT","trace_id":"t-9","env":"prod"}"#;
        let payload = parse_log_line(raw, &opts, None).expect("should parse json");

        assert_eq!(payload.service, "auth");
        assert_eq!(payload.level, "WARN");
        assert_eq!(payload.message, "Slow JWT");
        assert_eq!(payload.trace_id.as_deref(), Some("t-9"));
        assert_eq!(payload.environment.as_deref(), Some("prod"));
    }
}
