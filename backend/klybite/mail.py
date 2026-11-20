"""Sending email. Resend in production, the log when no key is set.

Set RESEND_API_KEY and KLYBITE_MAIL_FROM (an address on a domain verified in Resend).
Without a key, emails are printed to the log so sign-up works locally.
"""

from __future__ import annotations

import logging
import os
from dataclasses import dataclass
from typing import Protocol

import httpx

log = logging.getLogger("klybite.mail")

RESEND_URL = "https://api.resend.com/emails"


@dataclass(frozen=True)
class Email:
    to: str
    subject: str
    text: str


class Mailer(Protocol):
    async def send(self, email: Email) -> None: ...


class LogMailer:
    async def send(self, email: Email) -> None:
        log.warning(
            "email not sent (no RESEND_API_KEY) to=%s subject=%r\n%s",
            email.to,
            email.subject,
            email.text,
        )


class ResendMailer:
    def __init__(self, api_key: str, sender: str) -> None:
        self.api_key = api_key
        self.sender = sender

    async def send(self, email: Email) -> None:
        async with httpx.AsyncClient(timeout=15) as client:
            r = await client.post(
                RESEND_URL,
                headers={"Authorization": f"Bearer {self.api_key}"},
                json={
                    "from": self.sender,
                    "to": [email.to],
                    "subject": email.subject,
                    "text": email.text,
                },
            )
        if r.status_code >= 400:
            # Never raise into the request. Log it, the user can ask for a new link.
            log.error("resend failed status=%s body=%s", r.status_code, r.text[:500])


def from_env() -> Mailer:
    key = os.environ.get("RESEND_API_KEY")
    sender = os.environ.get("KLYBITE_MAIL_FROM")
    if not (key and sender):
        return LogMailer()
    return ResendMailer(key, sender)
