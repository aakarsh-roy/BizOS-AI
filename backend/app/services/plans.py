"""Plans and limits. The billing page and the enforcement both read this file.

The public pricing section has its own copy in frontend/lib/pricing.ts: change both together (a test compares them).
"""

from dataclasses import asdict, dataclass

UNLIMITED = 0


@dataclass(frozen=True)
class Plan:
    id: str
    name: str
    price_label: str
    ai_replies: int  # per calendar month; 0 means no limit
    members: int
    sources: int
    features: tuple[str, ...]
    amount_minor: int = 0  # in paise, used by the test checkout only
    resync: bool = False  # scheduled website refresh
    integrations: bool = False  # webhooks and API keys
    hide_brand: bool = False
    public: bool = True

    def public_view(self) -> dict:
        d = {k: v for k, v in asdict(self).items() if k in ("id", "name", "price_label", "ai_replies", "members", "sources")}
        return d | {"features": list(self.features)}


PLANS = {p.id: p for p in (
    Plan("free", "Free", "₹0", 100, 1, 10, ("100 AI replies a month", "Leads, tickets and handoff", "Unanswered questions list")),
    Plan("starter", "Starter", "₹1,199 a month", 1000, 5, 50, ("1,000 AI replies a month", "Website re-read every day or week", "5 team members"), 119900, resync=True),
    Plan("growth", "Growth", "₹3,499 a month", 4000, 15, 200, ("4,000 AI replies a month", "Your chat without our name on it", "Send events to other tools", "15 team members"),
         349900, resync=True, integrations=True, hide_brand=True),
    Plan("unlimited", "Full access", "Included", UNLIMITED, UNLIMITED, UNLIMITED, ("Everything included",), resync=True, integrations=True, hide_brand=True, public=False),
)}


def plan_of(workspace: dict) -> Plan:
    from app.core.config import get_settings
    return PLANS.get(workspace.get("plan") or "") or PLANS[get_settings().default_plan]
