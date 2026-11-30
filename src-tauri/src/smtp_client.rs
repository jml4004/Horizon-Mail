use crate::models::{AccountSecrets, ComposeEmailInput};
use base64::Engine;
use lettre::message::{header::ContentType, Attachment, Mailbox, MultiPart};
use lettre::transport::smtp::authentication::{Credentials, Mechanism};
use lettre::{Message, SmtpTransport, Transport};

fn parse_mailbox(raw: &str) -> Result<Mailbox, String> {
    raw.trim()
        .parse::<Mailbox>()
        .map_err(|e| format!("Invalid email address '{raw}': {e}"))
}

pub fn send_smtp_email(
    secrets: &AccountSecrets,
    oauth_token: Option<&str>,
    input: &ComposeEmailInput,
) -> Result<(), String> {
    let a = &secrets.account;
    let from_box: Mailbox = format!("{} <{}>", a.display_name, a.email)
        .parse()
        .or_else(|_| a.email.parse())
        .map_err(|e| format!("Invalid sender address: {e}"))?;

    let mut builder = Message::builder()
        .from(from_box)
        .subject(input.subject.trim());

    for rcpt in &input.to {
        if !rcpt.trim().is_empty() {
            builder = builder.to(parse_mailbox(rcpt)?);
        }
    }
    for rcpt in &input.cc {
        if !rcpt.trim().is_empty() {
            builder = builder.cc(parse_mailbox(rcpt)?);
        }
    }
    for rcpt in &input.bcc {
        if !rcpt.trim().is_empty() {
            builder = builder.bcc(parse_mailbox(rcpt)?);
        }
    }
    if let Some(reply_id) = input
        .in_reply_to
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
    {
        builder = builder.in_reply_to(reply_id.to_string());
    }

    let plain_body = if input.body_text.trim().is_empty() {
        input.subject.clone()
    } else {
        input.body_text.clone()
    };
    let html_body = if input.body_html.trim().is_empty() {
        format!("<p>{}</p>", plain_body.replace('\n', "<br/>"))
    } else {
        input.body_html.clone()
    };

    let alt = MultiPart::alternative_plain_html(plain_body, html_body);

    let email = if input.attachments.is_empty() {
        builder
            .multipart(alt)
            .map_err(|e| format!("Failed constructing email: {e}"))?
    } else {
        let mut mixed = MultiPart::mixed().multipart(alt);
        for att in &input.attachments {
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(&att.content_base64)
                .map_err(|e| format!("Invalid attachment base64 for {}: {e}", att.filename))?;
            let ct = ContentType::parse(&att.mime_type)
                .unwrap_or_else(|_| ContentType::parse("application/octet-stream").unwrap());
            mixed = mixed.singlepart(Attachment::new(att.filename.clone()).body(bytes, ct));
        }
        builder
            .multipart(mixed)
            .map_err(|e| format!("Failed constructing multipart email: {e}"))?
    };

    let (creds, mechanisms) = if a.auth_type == "oauth2" {
        let token = oauth_token.ok_or_else(|| "Missing OAuth2 access token".to_string())?;
        (
            Credentials::new(a.email.clone(), token.to_string()),
            vec![Mechanism::Xoauth2],
        )
    } else {
        let pass = secrets
            .password
            .clone()
            .ok_or_else(|| "Missing SMTP password".to_string())?;
        (
            Credentials::new(a.email.clone(), pass),
            vec![Mechanism::Plain, Mechanism::Login],
        )
    };

    let mailer = if a.smtp_security.eq_ignore_ascii_case("tls") {
        SmtpTransport::relay(&a.smtp_host)
            .map_err(|e| format!("SMTP TLS relay error: {e}"))?
            .port(a.smtp_port)
            .credentials(creds)
            .authentication(mechanisms)
            .build()
    } else {
        SmtpTransport::starttls_relay(&a.smtp_host)
            .map_err(|e| format!("SMTP STARTTLS relay error: {e}"))?
            .port(a.smtp_port)
            .credentials(creds)
            .authentication(mechanisms)
            .build()
    };

    mailer
        .send(&email)
        .map_err(|e| format!("SMTP send failed ({}:{}): {e}", a.smtp_host, a.smtp_port))?;

    Ok(())
}
