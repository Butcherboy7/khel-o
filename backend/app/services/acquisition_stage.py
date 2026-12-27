"""Pipeline stage for a café in the acquisition programme. Pure functions: easy to test, no database."""
from typing import Iterable, Optional

from app.schemas.acquisition import CONNECTED_KINDS

STAGE_LABELS = {
    "not_contacted": "Not contacted", "research_done": "Researched", "no_answer": "No answer", "call_back": "Call back",
    "contacted": "Spoke to them", "neutral": "Neutral", "info_pending": "Interested, info pending", "info_collected": "Info collected",
    "awaiting_photos": "Waiting for photos", "ready_for_review": "Waiting for founder review",
    "changes_requested": "Fix and resubmit", "published": "Published", "not_interested": "Not interested",
}
STAGES = tuple(STAGE_LABELS)

# stage -> Cafe.lead_status (the old Outreach desk and its funnel keep working)
_LEAD_STATUS = {
    "not_contacted": "new", "research_done": "new", "no_answer": "contacted", "call_back": "contacted", "contacted": "contacted", "neutral": "contacted",
    "info_pending": "interested", "info_collected": "interested", "awaiting_photos": "interested",
    "ready_for_review": "interested", "changes_requested": "interested", "published": None, "not_interested": "declined",
}
_NEVER_DOWNGRADE = ("onboarding", "joined", "dead")


def research_ticks(research: Optional[dict]) -> int:
    r = research or {}
    return sum(1 for k in ("mapsChecked", "instagramChecked", "phoneVerified", "hoursFound", "photosSeen") if r.get(k) is True)


def compute_stage(
    *, review_state: str, interest: Optional[str], research: Optional[dict], log_kinds_newest_first: Iterable[str],
    open_callback: bool, basic_ready: bool, has_usable_photos: bool,
) -> str:
    kinds = list(log_kinds_newest_first)
    if review_state == "published":
        return "published"
    if review_state == "submitted":
        return "ready_for_review"
    if review_state == "changes_requested":
        return "changes_requested"
    if interest == "not_interested":
        return "not_interested"
    if interest == "interested" and basic_ready:
        return "info_collected" if has_usable_photos else "awaiting_photos"
    if interest == "maybe":        # the "Neutral" button: neither a yes nor a no, so never counted as interested
        return "neutral"
    if interest == "interested":
        return "info_pending"
    contact = [k for k in kinds if k not in ("note", "stage_change", "submitted", "review")]
    if contact and contact[0] == "call_back" and open_callback:
        return "call_back"
    ever_connected = any(k in CONNECTED_KINDS for k in contact)
    if contact and contact[0] in ("no_answer", "busy") and not ever_connected:
        return "no_answer"
    if ever_connected:
        return "contacted"
    if research_ticks(research) >= 3:
        return "research_done"
    return "not_contacted"


def mirror_lead_status(stage: str, current: str) -> str:
    """The lead_status the café should carry for this stage. Never downgrades onboarding/joined/dead."""
    if current in _NEVER_DOWNGRADE:
        return current
    target = _LEAD_STATUS.get(stage)
    return current if target is None else target
