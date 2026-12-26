"""Plans and limits. Edit prices and limits here; the billing page and the enforcement both read this file."""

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
    public: bool = True

    def public_view(self) -> dict:
        d = asdict(self)
        d.pop("amount_minor")
        d.pop("public")
        return d | {"features": list(self.features)}


PLANS = {p.id: p for p in (
    Plan("free", "Free", "₹0", 100, 1, 10, ("100 AI replies a month", "Leads and tickets", "One team member")),
    Plan("starter", "Starter", "₹1,499 / month", 1500, 3, 50, ("1,500 AI replies a month", "Reply to visitors yourself", "3 team members", "Weekly website refresh"), 149900),
    Plan("growth", "Growth", "₹3,999 / month", 6000, 10, 200, ("6,000 AI replies a month", "10 team members", "Remove our branding", "Webhooks"), 399900),
    Plan("unlimited", "Full access", "Included", UNLIMITED, UNLIMITED, UNLIMITED, ("Everything included",), public=False),
)}


def plan_of(workspace: dict) -> Plan:
    from app.core.config import get_settings
    return PLANS.get(workspace.get("plan") or "") or PLANS[get_settings().default_plan]
