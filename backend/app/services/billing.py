"""Payment adapters. The rest of the app only knows checkout, cancel and verified events."""

import base64
import hashlib
import hmac
import json
import time
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Protocol

import httpx

from app.core.config import get_settings
from app.core.errors import ApiError, NotFound
from app.core.logging import get_logger
from app.db import system
from app.db.tenant import TenantDB, TenantViolation, now
from app.services.plans import PLANS

log = get_logger("services.billing")


@dataclass
class BillingEvent:
    id: str
    workspace_id: str | None
    subscription_id: str | None
    status: str  # active, past_due, cancelled
    plan: str | None = None
    renews_at: datetime | None = None
    ends: bool | None = None  # will stop at the end of the paid period; None when the provider does not say


class Provider(Protocol):
    name: str
    test_mode: bool

    async def checkout(self, workspace_id: str, plan: str, email: str) -> str: ...
    async def cancel(self, subscription_id: str) -> None: ...
    def parse_webhook(self, body: bytes, headers) -> BillingEvent | None: ...


class BadSignature(Exception):
    pass


def _pairs(raw: str) -> dict[str, str]:
    return dict(p.split("=", 1) for p in raw.replace(" ", "").split(",") if "=" in p)


async def _call(client: httpx.AsyncClient, method: str, url: str, **kw) -> dict:
    try:
        r = await client.request(method, url, **kw)
    except httpx.HTTPError as exc:
        raise ApiError("The payment service is not reachable. Please try again.", code="billing_unavailable", status=502) from exc
    if r.status_code >= 400:
        log.error("payment provider error", extra={"status": r.status_code, "body": r.text[:300]})
        raise ApiError("The payment service could not start this. Please try again or contact support.", code="billing_unavailable", status=502)
    return r.json()


class TestProvider:
    """A local checkout page for demos. No money moves and it cannot run in production."""
    name, test_mode = "test", True

    async def checkout(self, workspace_id, plan, email):
        return f"{get_settings().app_url}/settings/billing/test-checkout?plan={plan}"

    async def cancel(self, subscription_id):
        return None

    def parse_webhook(self, body, headers):
        raise BadSignature


class Stripe:
    name = "stripe"

    def __init__(self, transport=None):
        s = get_settings()
        self.test_mode = "_test_" in s.STRIPE_SECRET_KEY
        self.secret, self.prices = s.STRIPE_WEBHOOK_SECRET, _pairs(s.STRIPE_PRICE_IDS)
        self.client = httpx.AsyncClient(base_url="https://api.stripe.com/v1", auth=(s.STRIPE_SECRET_KEY, ""), timeout=20, transport=transport)

    async def checkout(self, workspace_id, plan, email):
        if plan not in self.prices:
            raise ApiError("This plan is not set up for payment yet.", code="billing_unavailable")
        app = get_settings().app_url
        data = {"mode": "subscription", "line_items[0][price]": self.prices[plan], "line_items[0][quantity]": "1", "customer_email": email,
                "success_url": f"{app}/settings/billing?paid=1", "cancel_url": f"{app}/settings/billing", "client_reference_id": workspace_id,
                "subscription_data[metadata][workspace_id]": workspace_id, "subscription_data[metadata][plan]": plan}
        return (await _call(self.client, "POST", "/checkout/sessions", data=data))["url"]

    async def cancel(self, subscription_id):
        await _call(self.client, "POST", f"/subscriptions/{subscription_id}", data={"cancel_at_period_end": "true"})

    def parse_webhook(self, body, headers):
        parts = [p.split("=", 1) for p in headers.get("stripe-signature", "").split(",") if "=" in p]
        ts = next((v for k, v in parts if k == "t"), "0")
        expected = hmac.new(self.secret.encode(), ts.encode() + b"." + body, hashlib.sha256).hexdigest()
        if not ts.isdigit() or abs(time.time() - int(ts)) > 300 or not any(k == "v1" and hmac.compare_digest(v, expected) for k, v in parts):
            raise BadSignature
        event = json.loads(body)
        if not event["type"].startswith("customer.subscription."):
            return None
        sub = event["data"]["object"]
        # "unpaid" means Stripe has given up on the retries.
        status = {"active": "active", "trialing": "active", "past_due": "past_due"}.get(sub["status"], "cancelled")
        if sub["status"] == "incomplete":
            return None
        if event["type"].endswith("deleted"):
            status = "cancelled"
        end = sub.get("current_period_end") or ((sub.get("items") or {}).get("data") or [{}])[0].get("current_period_end")
        meta = sub.get("metadata") or {}
        return BillingEvent(event["id"], meta.get("workspace_id"), sub["id"], status, meta.get("plan"), datetime.fromtimestamp(end, UTC) if end else None,
                            bool(sub.get("cancel_at_period_end")))


class Razorpay:
    name = "razorpay"

    def __init__(self, transport=None):
        s = get_settings()
        self.test_mode = s.RAZORPAY_KEY_ID.startswith("rzp_test_")
        self.secret, self.plans = s.RAZORPAY_WEBHOOK_SECRET, _pairs(s.RAZORPAY_PLAN_IDS)
        token = base64.b64encode(f"{s.RAZORPAY_KEY_ID}:{s.RAZORPAY_KEY_SECRET}".encode()).decode()
        self.client = httpx.AsyncClient(base_url="https://api.razorpay.com/v1", headers={"Authorization": f"Basic {token}"}, timeout=20, transport=transport)

    async def checkout(self, workspace_id, plan, email):
        if plan not in self.plans:
            raise ApiError("This plan is not set up for payment yet.", code="billing_unavailable")
        sub = await _call(self.client, "POST", "/subscriptions", json={"plan_id": self.plans[plan], "total_count": 120, "customer_notify": 1,
                                                                       "notes": {"workspace_id": workspace_id, "plan": plan}})
        return sub["short_url"]

    async def cancel(self, subscription_id):
        await _call(self.client, "POST", f"/subscriptions/{subscription_id}/cancel", json={"cancel_at_cycle_end": 1})

    def parse_webhook(self, body, headers):
        expected = hmac.new(self.secret.encode(), body, hashlib.sha256).hexdigest()
        if not hmac.compare_digest(headers.get("x-razorpay-signature", ""), expected):
            raise BadSignature
        event = json.loads(body)
        kind = event.get("event", "")
        status = {"subscription.activated": "active", "subscription.charged": "active", "subscription.resumed": "active", "subscription.pending": "past_due",
                  "subscription.halted": "cancelled", "subscription.cancelled": "cancelled", "subscription.completed": "cancelled"}.get(kind)
        if not status:
            return None
        sub = event["payload"]["subscription"]["entity"]
        notes = sub.get("notes") if isinstance(sub.get("notes"), dict) else {}
        end = sub.get("current_end")
        return BillingEvent(headers.get("x-razorpay-event-id") or f"{sub['id']}:{kind}:{event.get('created_at')}", notes.get("workspace_id"), sub["id"], status, notes.get("plan"),
                            datetime.fromtimestamp(end, UTC) if end else None)


_provider: Provider | None = None


def get_provider() -> Provider:
    global _provider
    kind = get_settings().BILLING_PROVIDER
    if kind == "disabled":
        raise ApiError("Billing is not used in this installation.", code="billing_disabled", status=404)
    if _provider is None or _provider.name != kind:
        _provider = {"test": TestProvider, "stripe": Stripe, "razorpay": Razorpay}[kind]()
    return _provider


def set_provider(p: Provider | None) -> None:
    global _provider
    _provider = p


async def apply_event(event: BillingEvent) -> None:
    """Idempotent. A past-due account keeps its plan while the provider retries the payment."""
    if not await system.first_billing_event(event.id):
        return
    try:
        await _apply(event)
    except Exception:
        await system.forget_billing_event(event.id)  # the provider sends it again, and then it must count
        raise


async def _apply(event: BillingEvent) -> None:
    workspace_id = (event.subscription_id and await system.workspace_id_for_subscription(event.subscription_id)) or event.workspace_id
    if not workspace_id:
        log.error("payment event without a workspace", extra={"event_id": event.id})
        return
    try:
        db = TenantDB(workspace_id)
        current = (await db.workspace()).get("billing") or {}
    except (NotFound, TenantViolation):
        log.error("payment event for an unknown workspace", extra={"event_id": event.id})
        return
    same = current.get("subscription_id") == event.subscription_id
    if current.get("subscription_id") and not same and (event.status != "active" or event.ends):
        return  # news about an old subscription after a new one started
    if same and current.get("status") == "cancelled" and current.get("provider") != "test":
        return  # events can arrive out of order, and a subscription that ended never starts again
    ends = event.ends if event.ends is not None else same and bool(current.get("cancel_at_period_end"))
    changes: dict = {"billing": {"provider": get_settings().BILLING_PROVIDER, "subscription_id": event.subscription_id, "status": event.status,
                                 "renews_at": event.renews_at, "cancel_at_period_end": ends and event.status != "cancelled", "updated_at": now()}}
    if event.status == "active" and event.plan in PLANS and PLANS[event.plan].public:
        changes["plan"] = event.plan
    elif event.status == "cancelled":
        changes["plan"] = "free"
    await db.update_workspace({"$set": changes})
    from app.services.audit import record
    await record(db, None, "billing.updated", f"Plan status: {event.status}")
