use crate::models::{MonitorTarget, TelemetryEvent};
use chrono::Utc;
use futures_util::stream::{self, StreamExt};
use reqwest::Client;
use rustls::{
    CertificateError, ClientConfig, DigitallySignedStruct, RootCertStore, SignatureScheme,
    client::{
        WebPkiServerVerifier,
        danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier},
    },
    pki_types::{CertificateDer, ServerName, UnixTime},
};
use sqlx::SqlitePool;
use std::{
    net::{IpAddr, SocketAddr},
    sync::Arc,
    time::{Duration, Instant},
};
use tokio::{
    net::{TcpStream, ToSocketAddrs},
    sync::{broadcast, watch},
    time::{self, timeout},
};
use tokio_rustls::TlsConnector;
use tracing::{error, info, warn};
use url::{Host, Url};
use x509_parser::prelude::*;

const MAX_CONCURRENT_CHECKS: usize = 16;

pub fn ensure_rustls_provider() {
    let _ = rustls::crypto::ring::default_provider().install_default();
}

pub fn build_http_client() -> Client {
    ensure_rustls_provider();
    Client::builder()
        .timeout(Duration::from_secs(10))
        .user_agent("TelemetryCore-UptimeMonitor/0.1")
        .build()
        .expect("Gagal membuat reqwest HTTP client")
}

pub fn build_direct_http_client() -> Client {
    ensure_rustls_provider();
    Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(10))
        .user_agent("TelemetryCore-UptimeMonitor/0.1")
        .build()
        .expect("Gagal membuat reqwest HTTP client")
}

pub fn is_loopback_url(raw_url: &str) -> bool {
    let Ok(parsed) = Url::parse(raw_url) else {
        return false;
    };
    match parsed.host() {
        Some(Host::Domain(host)) => {
            host.eq_ignore_ascii_case("localhost") || host.ends_with(".localhost")
        }
        Some(Host::Ipv4(ip)) => ip.is_loopback(),
        Some(Host::Ipv6(ip)) => ip.is_loopback(),
        None => false,
    }
}

pub async fn check_target_now(
    pool: &SqlitePool,
    live_tx: &broadcast::Sender<TelemetryEvent>,
    target: MonitorTarget,
) -> TelemetryEvent {
    let client = if is_loopback_url(&target.url) {
        build_direct_http_client()
    } else {
        build_http_client()
    };
    let tls_connector = build_tls_connector();
    poll_single_target(pool, &client, &tls_connector, live_tx, target).await
}

pub async fn run_uptime_poller(
    pool: SqlitePool,
    live_tx: broadcast::Sender<TelemetryEvent>,
    interval_secs: u64,
    mut shutdown_rx: watch::Receiver<bool>,
) {
    let http_client = build_http_client();
    let direct_http_client = build_direct_http_client();
    let tls_connector = build_tls_connector();
    let interval_secs = interval_secs.max(1);
    let mut ticker = time::interval(Duration::from_secs(interval_secs));
    ticker.set_missed_tick_behavior(time::MissedTickBehavior::Delay);

    info!(
        "Uptime poller aktif dengan interval {} detik",
        interval_secs
    );

    loop {
        tokio::select! {
            _ = ticker.tick() => {}
            _ = wait_for_shutdown(&mut shutdown_rx) => {
                info!("Uptime poller berhenti dengan aman");
                break;
            }
        }

        let targets = match sqlx::query_as::<_, MonitorTarget>(
            "SELECT id, name, url, active FROM monitors WHERE active = 1",
        )
        .fetch_all(&pool)
        .await
        {
            Ok(rows) => rows,
            Err(err) => {
                error!("Gagal membaca daftar monitors dari SQLite: {:?}", err);
                continue;
            }
        };

        if targets.is_empty() {
            continue;
        }

        // Jalankan pengecekan target secara paralel dengan batas konkurensi
        let poll_cycle =
            stream::iter(targets).for_each_concurrent(MAX_CONCURRENT_CHECKS, |target| {
                let client = if is_loopback_url(&target.url) {
                    direct_http_client.clone()
                } else {
                    http_client.clone()
                };
                let connector = tls_connector.clone();
                let db = pool.clone();
                let tx = live_tx.clone();

                async move {
                    let _ = poll_single_target(&db, &client, &connector, &tx, target).await;
                }
            });

        tokio::select! {
            _ = poll_cycle => {}
            _ = wait_for_shutdown(&mut shutdown_rx) => {
                info!("Uptime poller berhenti saat siklus berlangsung");
                break;
            }
        }
    }
}

async fn wait_for_shutdown(shutdown_rx: &mut watch::Receiver<bool>) {
    if *shutdown_rx.borrow() {
        return;
    }
    while shutdown_rx.changed().await.is_ok() {
        if *shutdown_rx.borrow() {
            return;
        }
    }
}

async fn poll_single_target(
    pool: &SqlitePool,
    client: &Client,
    tls_connector: &TlsConnector,
    live_tx: &broadcast::Sender<TelemetryEvent>,
    target: MonitorTarget,
) -> TelemetryEvent {
    let start = Instant::now();
    let http_result = client.get(&target.url).send().await;
    let latency_ms = u64::try_from(start.elapsed().as_millis()).unwrap_or(u64::MAX);

    let mut final_https_url: Option<String> = None;
    let mut skip_ssl_due_to_timeout = false;

    let (is_up, status_code, err_msg) = match http_result {
        Ok(resp) => {
            let code = resp.status().as_u16();
            let ok = resp.status().is_success() || resp.status().is_redirection();
            if resp.url().scheme().eq_ignore_ascii_case("https") {
                final_https_url = Some(resp.url().to_string());
            }
            (ok, code, None)
        }
        Err(err) => {
            skip_ssl_due_to_timeout = err.is_timeout();
            let reason = if err.is_timeout() {
                "Request timeout (lebih dari 10 detik)".to_string()
            } else if err.is_connect() {
                format!("Gagal terhubung ke host tujuan: {}", err)
            } else {
                err.to_string()
            };
            (false, 0, Some(reason))
        }
    };

    // Periksa masa berlaku sertifikat SSL jika target (atau redirect akhirnya) menggunakan HTTPS
    let ssl_target_url = final_https_url.as_deref().or_else(|| {
        Url::parse(&target.url)
            .ok()
            .filter(|u| u.scheme().eq_ignore_ascii_case("https"))
            .map(|_| target.url.as_str())
    });

    let ssl_days_remaining = if !skip_ssl_due_to_timeout {
        if let Some(https_url) = ssl_target_url {
            match inspect_ssl_expiry(tls_connector, https_url).await {
                Ok(days) => {
                    if days <= 14 {
                        warn!(
                            "Sertifikat SSL {} mendekati/melewati kedaluwarsa ({} hari)!",
                            https_url, days
                        );
                    }
                    Some(days)
                }
                Err(err) => {
                    warn!("Gagal memeriksa SSL untuk {}: {}", https_url, err);
                    None
                }
            }
        } else {
            None
        }
    } else {
        None
    };

    let checked_at = Utc::now();
    let latency_db = i64::try_from(latency_ms).unwrap_or(i64::MAX);

    // Simpan hasil pengecekan ke tabel uptime_checks
    if let Err(err) = sqlx::query(
        "INSERT INTO uptime_checks
         (monitor_id, is_up, status_code, latency_ms, ssl_days_remaining, error_message, checked_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(target.id)
    .bind(is_up)
    .bind(i64::from(status_code))
    .bind(latency_db)
    .bind(ssl_days_remaining)
    .bind(&err_msg)
    .bind(checked_at.to_rfc3339())
    .execute(pool)
    .await
    {
        error!("Gagal menyimpan hasil uptime_check: {:?}", err);
    }

    // Siarkan pembaruan real-time ke klien SSE yang terhubung
    let event = TelemetryEvent::Uptime {
        monitor_id: target.id,
        name: target.name,
        target: target.url,
        is_up,
        status: status_code,
        latency_ms,
        ssl_days_remaining,
        error: err_msg,
        checked_at,
    };
    let _ = live_tx.send(event.clone());
    event
}

#[derive(Debug)]
struct SslInspectorVerifier {
    inner: Arc<WebPkiServerVerifier>,
}

impl ServerCertVerifier for SslInspectorVerifier {
    fn verify_server_cert(
        &self,
        end_entity: &CertificateDer<'_>,
        intermediates: &[CertificateDer<'_>],
        server_name: &ServerName<'_>,
        ocsp_response: &[u8],
        now: UnixTime,
    ) -> Result<ServerCertVerified, rustls::Error> {
        match self.inner.verify_server_cert(
            end_entity,
            intermediates,
            server_name,
            ocsp_response,
            now,
        ) {
            Ok(verified) => Ok(verified),
            // Tetap izinkan inspeksi tanggal kedaluwarsa saat sertifikat sudah expired atau belum berlaku
            Err(rustls::Error::InvalidCertificate(
                CertificateError::Expired | CertificateError::NotValidYet,
            )) => Ok(ServerCertVerified::assertion()),
            Err(err) => Err(err),
        }
    }

    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        self.inner.verify_tls12_signature(message, cert, dss)
    }

    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        self.inner.verify_tls13_signature(message, cert, dss)
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.inner.supported_verify_schemes()
    }
}

fn build_tls_connector() -> TlsConnector {
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let mut root_store = RootCertStore::empty();
    root_store.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());

    let webpki_verifier =
        WebPkiServerVerifier::builder_with_provider(Arc::new(root_store), provider.clone())
            .build()
            .expect("Gagal membuat WebPkiServerVerifier");

    let config = ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .expect("Versi protokol TLS tidak valid")
        .dangerous()
        .with_custom_certificate_verifier(Arc::new(SslInspectorVerifier {
            inner: webpki_verifier,
        }))
        .with_no_client_auth();

    TlsConnector::from(Arc::new(config))
}

async fn connect_tcp_with_timeout<A: ToSocketAddrs>(addr: A) -> Result<TcpStream, String> {
    timeout(Duration::from_secs(5), TcpStream::connect(addr))
        .await
        .map_err(|_| "TCP connect timeout saat cek SSL".to_string())?
        .map_err(|e| format!("TCP connect error: {}", e))
}

fn calculate_days_remaining(expiry_ts: i64, now_ts: i64) -> i64 {
    expiry_ts.saturating_sub(now_ts).div_euclid(86_400)
}

async fn inspect_ssl_expiry(connector: &TlsConnector, raw_url: &str) -> Result<i64, String> {
    let parsed = Url::parse(raw_url).map_err(|e| format!("URL tidak valid: {}", e))?;
    let port = parsed.port_or_known_default().unwrap_or(443);

    let (tcp_stream, server_name) = match parsed.host() {
        Some(Host::Domain(domain)) => {
            let domain_owned = domain.to_string();
            let stream = connect_tcp_with_timeout((domain_owned.as_str(), port)).await?;
            let name = ServerName::try_from(domain_owned)
                .map_err(|_| "Nama domain TLS tidak valid".to_string())?;
            (stream, name)
        }
        Some(Host::Ipv4(ip)) => {
            let stream = connect_tcp_with_timeout(SocketAddr::from((ip, port))).await?;
            (stream, ServerName::from(IpAddr::V4(ip)))
        }
        Some(Host::Ipv6(ip)) => {
            let stream = connect_tcp_with_timeout(SocketAddr::from((ip, port))).await?;
            (stream, ServerName::from(IpAddr::V6(ip)))
        }
        None => return Err("Host tidak ditemukan pada URL".to_string()),
    };

    let tls_stream = timeout(
        Duration::from_secs(5),
        connector.connect(server_name, tcp_stream),
    )
    .await
    .map_err(|_| "TLS handshake timeout".to_string())?
    .map_err(|e| format!("TLS handshake gagal: {}", e))?;

    let (_, session) = tls_stream.get_ref();
    let certs = session
        .peer_certificates()
        .ok_or_else(|| "Server tidak mengirimkan sertifikat".to_string())?;

    let leaf_cert = certs
        .first()
        .ok_or_else(|| "Rantai sertifikat kosong".to_string())?;

    let (_, x509) = X509Certificate::from_der(leaf_cert.as_ref())
        .map_err(|e| format!("Gagal parsing X.509 DER: {}", e))?;

    let expiry_ts = x509.validity().not_after.timestamp();
    let now_ts = Utc::now().timestamp();
    Ok(calculate_days_remaining(expiry_ts, now_ts))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{Router, http::StatusCode, routing::get};
    use sqlx::sqlite::SqlitePoolOptions;
    use tokio::net::TcpListener;

    #[test]
    fn tls_connector_and_reqwest_build_without_provider_panic() {
        ensure_rustls_provider();
        let _connector = build_tls_connector();
        let _client = Client::builder().build().unwrap();
    }

    #[test]
    fn days_remaining_uses_floor_division_for_expired_certs() {
        // Kedaluwarsa 1 detik yang lalu -> -1 hari (bukan 0)
        assert_eq!(calculate_days_remaining(1_000, 1_001), -1);
        // Kedaluwarsa 25 jam yang lalu -> -2 hari
        assert_eq!(calculate_days_remaining(0, 90_000), -2);
        // Tersisa 23 jam -> 0 hari
        assert_eq!(calculate_days_remaining(82_800, 0), 0);
        // Tersisa tepat 10 hari
        assert_eq!(calculate_days_remaining(864_000, 0), 10);
    }

    #[tokio::test]
    async fn poll_single_target_records_up_and_down_states() {
        ensure_rustls_provider();

        let app = Router::new()
            .route("/ok", get(|| async { StatusCode::OK }))
            .route("/fail", get(|| async { StatusCode::INTERNAL_SERVER_ERROR }));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            axum::serve(listener, app).await.unwrap();
        });

        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();

        sqlx::query(
            "CREATE TABLE monitors (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                url TEXT NOT NULL UNIQUE,
                active INTEGER NOT NULL DEFAULT 1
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

        let client = Client::builder()
            .no_proxy()
            .timeout(Duration::from_secs(2))
            .build()
            .unwrap();
        let connector = build_tls_connector();
        let (live_tx, mut live_rx) = broadcast::channel(16);

        let ok_target = MonitorTarget {
            id: 1,
            name: "Local OK".into(),
            url: format!("http://{}/ok", addr),
            active: true,
        };
        let _ = poll_single_target(&pool, &client, &connector, &live_tx, ok_target).await;

        let fail_target = MonitorTarget {
            id: 2,
            name: "Local 500".into(),
            url: format!("http://{}/fail", addr),
            active: true,
        };
        let _ = poll_single_target(&pool, &client, &connector, &live_tx, fail_target).await;

        let rows: Vec<(i64, bool, i64, Option<i64>)> = sqlx::query_as(
            "SELECT monitor_id, is_up, status_code, ssl_days_remaining FROM uptime_checks ORDER BY id",
        )
        .fetch_all(&pool)
        .await
        .unwrap();

        assert_eq!(rows, vec![(1, true, 200, None), (2, false, 500, None)]);

        match live_rx.recv().await.unwrap() {
            TelemetryEvent::Uptime {
                monitor_id,
                is_up,
                status,
                ..
            } => {
                assert_eq!(monitor_id, 1);
                assert!(is_up);
                assert_eq!(status, 200);
            }
            _ => panic!("Diharapkan TelemetryEvent::Uptime"),
        }

        match live_rx.recv().await.unwrap() {
            TelemetryEvent::Uptime {
                monitor_id,
                is_up,
                status,
                ..
            } => {
                assert_eq!(monitor_id, 2);
                assert!(!is_up);
                assert_eq!(status, 500);
            }
            _ => panic!("Diharapkan TelemetryEvent::Uptime"),
        }

        server.abort();
    }

    #[tokio::test]
    async fn poller_exits_cleanly_on_shutdown_signal() {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        let (live_tx, _) = broadcast::channel(16);
        let (shutdown_tx, shutdown_rx) = watch::channel(false);

        let handle = tokio::spawn(run_uptime_poller(pool, live_tx, 30, shutdown_rx));
        tokio::time::sleep(Duration::from_millis(50)).await;
        shutdown_tx.send(true).unwrap();

        tokio::time::timeout(Duration::from_secs(2), handle)
            .await
            .expect("uptime_poller harus berhenti saat shutdown")
            .unwrap();
    }
}
