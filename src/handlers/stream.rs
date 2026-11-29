use crate::{
    models::{StreamFilterQuery, TelemetryEvent},
    state::AppState,
};
use axum::{
    extract::{Query, State},
    response::sse::{Event, KeepAlive, Sse},
};
use futures_util::stream::{Stream, StreamExt};
use std::{convert::Infallible, sync::Arc, time::Duration};
use tokio::sync::watch;
use tokio_stream::wrappers::{BroadcastStream, errors::BroadcastStreamRecvError};
use tracing::{error, warn};

#[derive(Debug, Clone)]
struct CompiledFilter {
    levels: Vec<String>,
    service: Option<String>,
    ticket_id: Option<String>,
    environment: Option<String>,
    query_lower: Option<String>,
    logs_only: bool,
}

impl CompiledFilter {
    fn from_query(query: StreamFilterQuery) -> Self {
        let levels: Vec<String> = query
            .level
            .as_deref()
            .unwrap_or("")
            .split(',')
            .map(str::trim)
            .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("ALL"))
            .map(str::to_uppercase)
            .collect();

        let clean = |v: Option<String>| v.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());

        let service = clean(query.service);
        let ticket_id = clean(query.ticket_id);
        let environment = clean(query.environment);
        let query_lower = clean(query.q).map(|s| s.to_lowercase());

        let has_log_filter = !levels.is_empty()
            || service.is_some()
            || ticket_id.is_some()
            || environment.is_some()
            || query_lower.is_some();

        let logs_only = query.logs_only.unwrap_or(has_log_filter);

        Self {
            levels,
            service,
            ticket_id,
            environment,
            query_lower,
            logs_only,
        }
    }

    fn matches(&self, event: &TelemetryEvent) -> bool {
        match event {
            TelemetryEvent::Uptime { .. } => !self.logs_only,
            TelemetryEvent::Log(log) => {
                if !self.levels.is_empty() && !self.levels.iter().any(|l| l == &log.level) {
                    return false;
                }
                if let Some(svc) = &self.service
                    && &log.service != svc
                {
                    return false;
                }
                if let Some(tid) = &self.ticket_id
                    && log.ticket_id.as_deref() != Some(tid.as_str())
                {
                    return false;
                }
                if let Some(env) = &self.environment
                    && log.environment.as_deref() != Some(env.as_str())
                {
                    return false;
                }
                if let Some(needle) = &self.query_lower {
                    let hay = [
                        log.service.as_str(),
                        log.message.as_str(),
                        log.metadata.as_deref().unwrap_or(""),
                        log.ticket_id.as_deref().unwrap_or(""),
                        log.trace_id.as_deref().unwrap_or(""),
                        log.host.as_deref().unwrap_or(""),
                    ];
                    if !hay.iter().any(|part| part.to_lowercase().contains(needle)) {
                        return false;
                    }
                }
                true
            }
        }
    }
}

async fn wait_for_shutdown(mut shutdown_rx: watch::Receiver<bool>) {
    if *shutdown_rx.borrow() {
        return;
    }
    while shutdown_rx.changed().await.is_ok() {
        if *shutdown_rx.borrow() {
            return;
        }
    }
}

pub async fn sse_stream(
    State(state): State<AppState>,
    Query(query): Query<StreamFilterQuery>,
) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let rx = state.live_tx.subscribe();
    let shutdown = wait_for_shutdown(state.shutdown_rx.clone());
    let filter = Arc::new(CompiledFilter::from_query(query));

    let stream = BroadcastStream::new(rx)
        .take_until(shutdown)
        .filter_map(move |msg| {
            let filter = Arc::clone(&filter);
            async move {
                match msg {
                    Ok(event) => {
                        if !filter.matches(&event) {
                            return None;
                        }
                        match serde_json::to_string(&event) {
                            Ok(json) => Some(Ok(Event::default().data(json))),
                            Err(err) => {
                                error!("Gagal serialisasi TelemetryEvent ke JSON: {:?}", err);
                                None
                            }
                        }
                    }
                    Err(BroadcastStreamRecvError::Lagged(skipped)) => {
                        warn!("SSE client tertinggal, melewati {} event", skipped);
                        None
                    }
                }
            }
        });

    Sse::new(stream).keep_alive(
        KeepAlive::new()
            .interval(Duration::from_secs(15))
            .text("keep-alive"),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::StoredLog;
    use chrono::Utc;

    fn sample_log(
        service: &str,
        level: &str,
        ticket_id: Option<&str>,
        msg: &str,
    ) -> TelemetryEvent {
        TelemetryEvent::Log(StoredLog {
            service: service.into(),
            level: level.into(),
            message: msg.into(),
            metadata: Some(r#"{"region":"id-jkt"}"#.into()),
            ticket_id: ticket_id.map(str::to_string),
            trace_id: Some("req-99".into()),
            environment: Some("prod".into()),
            host: Some("web-01".into()),
            timestamp: Utc::now(),
        })
    }

    fn sample_uptime() -> TelemetryEvent {
        TelemetryEvent::Uptime {
            monitor_id: 1,
            name: "API".into(),
            target: "https://example.com".into(),
            is_up: true,
            status: 200,
            latency_ms: 40,
            ssl_days_remaining: Some(30),
            error: None,
            checked_at: Utc::now(),
        }
    }

    #[test]
    fn unfiltered_stream_passes_both_logs_and_uptime() {
        let filter = CompiledFilter::from_query(StreamFilterQuery::default());
        assert!(filter.matches(&sample_log("auth", "INFO", None, "ok")));
        assert!(filter.matches(&sample_uptime()));
    }

    #[test]
    fn filtered_stream_matches_level_service_ticket_and_query() {
        let filter = CompiledFilter::from_query(StreamFilterQuery {
            level: Some("error,fatal".into()),
            service: Some("billing".into()),
            ticket_id: Some("KZN-20261129-001122".into()),
            environment: Some("prod".into()),
            q: Some("timeout".into()),
            logs_only: None,
        });

        assert!(!filter.matches(&sample_uptime()));
        assert!(!filter.matches(&sample_log("billing", "INFO", None, "timeout")));
        assert!(!filter.matches(&sample_log(
            "auth",
            "ERROR",
            Some("KZN-20261129-001122"),
            "timeout"
        )));
        assert!(filter.matches(&sample_log(
            "billing",
            "ERROR",
            Some("KZN-20261129-001122"),
            "Upstream bank timeout"
        )));
    }
}
