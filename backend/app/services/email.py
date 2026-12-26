"""Email. With SMTP settings it is sent; without them it is kept in the outbox collection and logged as such."""

import html
from email.message import EmailMessage

import aiosmtplib

from app.core.config import get_settings
from app.core.logging import get_logger
from app.db import system

log = get_logger("services.email")


async def queue_email(to: str, subject: str, lines: list[str], button: tuple[str, str] | None = None, workspace_id: str | None = None) -> None:
    await system.enqueue_job("email", workspace_id, {"to": to, "subject": subject, "lines": lines, "button": list(button) if button else None})


def render(subject: str, lines: list[str], button: list | None) -> tuple[str, str]:
    s = get_settings()
    text = "\n\n".join(lines + ([f"{button[0]}: {button[1]}"] if button else []) + [f"-- \n{s.BRAND_NAME}"])
    body = "".join(f'<p style="margin:0 0 14px;white-space:pre-line">{html.escape(line)}</p>' for line in lines)
    if button:
        body += (f'<p style="margin:22px 0"><a href="{html.escape(button[1], quote=True)}" style="background:{html.escape(s.BRAND_COLOR)};color:#fff;'
                 f'padding:11px 18px;border-radius:6px;text-decoration:none;font-weight:600">{html.escape(button[0])}</a></p>')
    page = (f'<!doctype html><html><body style="margin:0;background:#f4f6f5;padding:24px;font-family:Segoe UI,Helvetica,Arial,sans-serif;color:#18211d">'
            f'<div style="max-width:520px;margin:auto;background:#fff;border:1px solid #dde3e0;border-radius:8px;padding:28px;font-size:15px;line-height:1.55">'
            f'<h1 style="font-size:19px;margin:0 0 16px">{html.escape(subject)}</h1>{body}'
            f'<p style="margin:26px 0 0;color:#5d6b65;font-size:13px">{html.escape(s.BRAND_NAME)}</p></div></body></html>')
    return text, page


async def send_email(payload: dict) -> None:
    s = get_settings()
    text, page = render(payload["subject"], payload["lines"], payload.get("button"))
    status = "stored"
    if s.smtp_enabled:
        msg = EmailMessage()
        msg["From"], msg["To"], msg["Subject"] = s.EMAIL_FROM, payload["to"], payload["subject"].replace("\n", " ")
        msg.set_content(text)
        msg.add_alternative(page, subtype="html")
        await aiosmtplib.send(msg, hostname=s.SMTP_HOST, port=s.SMTP_PORT, username=s.SMTP_USERNAME or None, password=s.SMTP_PASSWORD or None,
                              use_tls=s.SMTP_TLS == "ssl", start_tls=s.SMTP_TLS == "starttls", timeout=20)
        status = "sent"
    # Links are one-time secrets: they are only kept when there is no other way to read the message.
    await system.record_email({"to": payload["to"], "subject": payload["subject"], "status": status, "text": text if status == "stored" else None})
    log.info("email " + status, extra={"subject": payload["subject"]})
