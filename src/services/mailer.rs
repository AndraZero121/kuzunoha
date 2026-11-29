use crate::services::ai::ResolvedSettings;
use lettre::{
    AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor,
    message::{Mailbox, MultiPart, SinglePart, header::ContentType},
    transport::smtp::authentication::Credentials,
};

pub fn is_smtp_configured(settings: &ResolvedSettings) -> bool {
    !settings.smtp_host.trim().is_empty()
        && !settings.smtp_from.trim().is_empty()
        && !settings.mailer_to.trim().is_empty()
}

/// Send an HTML + plain-text telemetry digest via async SMTP (`rustls`).
pub async fn send_digest_email(
    settings: &ResolvedSettings,
    subject: &str,
    plain_markdown: &str,
    html_body: &str,
    override_recipients: Option<&str>,
) -> Result<String, String> {
    if settings.smtp_host.trim().is_empty() {
        return Err("SMTP_HOST belum dikonfigurasi".into());
    }
    if settings.smtp_from.trim().is_empty() {
        return Err("SMTP_FROM belum dikonfigurasi".into());
    }

    let raw_to = override_recipients
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(settings.mailer_to.trim());

    if raw_to.is_empty() {
        return Err("Alamat tujuan email (MAILER_TO) belum diisi".into());
    }

    let from_mailbox: Mailbox = settings
        .smtp_from
        .trim()
        .parse()
        .map_err(|_| format!("Format SMTP_FROM tidak valid: '{}'", settings.smtp_from))?;

    let mut recipients = Vec::new();
    for entry in raw_to.split(',').map(str::trim).filter(|s| !s.is_empty()) {
        let mb: Mailbox = entry
            .parse()
            .map_err(|_| format!("Format alamat email tujuan tidak valid: '{entry}'"))?;
        recipients.push(mb);
    }
    if recipients.is_empty() {
        return Err("Minimal satu email tujuan valid diperlukan".into());
    }

    crate::workers::uptime_poller::ensure_rustls_provider();

    let mut builder = match settings.smtp_port {
        465 => AsyncSmtpTransport::<Tokio1Executor>::relay(settings.smtp_host.trim())
            .map_err(|e| format!("Gagal konfigurasi SMTP TLS relay: {e}"))?,
        25 | 1025 => {
            AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(settings.smtp_host.trim())
        }
        _ => AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(settings.smtp_host.trim())
            .map_err(|e| format!("Gagal konfigurasi SMTP STARTTLS relay: {e}"))?,
    };

    builder = builder.port(settings.smtp_port);

    if !settings.smtp_username.trim().is_empty() || !settings.smtp_password.trim().is_empty() {
        builder = builder.credentials(Credentials::new(
            settings.smtp_username.trim().to_string(),
            settings.smtp_password.clone(),
        ));
    }

    let transport = builder.build();

    let mut sent_to = Vec::new();
    for recipient in recipients {
        let addr_display = recipient.to_string();
        let email = Message::builder()
            .from(from_mailbox.clone())
            .to(recipient)
            .subject(subject)
            .multipart(
                MultiPart::alternative()
                    .singlepart(
                        SinglePart::builder()
                            .header(ContentType::TEXT_PLAIN)
                            .body(plain_markdown.to_string()),
                    )
                    .singlepart(
                        SinglePart::builder()
                            .header(ContentType::TEXT_HTML)
                            .body(html_body.to_string()),
                    ),
            )
            .map_err(|e| format!("Gagal menyusun payload email MIME: {e}"))?;

        transport
            .send(email)
            .await
            .map_err(|e| format!("Gagal mengirim email via SMTP ke {addr_display}: {e}"))?;

        sent_to.push(addr_display);
    }

    Ok(sent_to.join(", "))
}
