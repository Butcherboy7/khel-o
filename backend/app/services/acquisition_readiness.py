"""How ready a café's listing is: Basic (can be submitted), Verified (owner-confirmed), Full onboarding (founder finishes).

Pure: takes the *effective* listing (live café values overlaid with the intern's draft) as plain dicts.
Optional inventory (no Xbox, no VR) never lowers a percentage: only the checks below count.
"""
from typing import Any, Optional

from app.core import taxonomy
from app.schemas.acquisition import SPOKE_KINDS

PLACEHOLDER_PHONE = "0000000000"


def _s(v: Any) -> str:
    return (v or "").strip() if isinstance(v, str) else ("" if v is None else str(v))


def _digits(v: Any) -> str:
    return "".join(c for c in _s(v) if c.isdigit())


def _priced(item: dict) -> bool:
    p = item.get("price") or {}
    return bool(p.get("amount")) and float(p.get("amount") or 0) > 0 and bool(p.get("unit"))


def _item_name(it: dict) -> str:
    return _s(it.get("name") or it.get("customName") or ((taxonomy.node(it.get("taxonomyKey")) or {}).get("activity") or {}).get("label") or it.get("taxonomyKey") or "this setup")


TEAM_ONLY_PHOTO = "price_menu"      # the owner's rate card: for checking prices, never shown to players


def photo_ok(p: dict) -> bool:
    """Only photos we know we may use: a source is chosen, it isn't 'permission pending', and it isn't the price menu (team only)."""
    return p.get("category") != TEAM_ONLY_PHOTO and bool(p.get("source")) and p.get("source") != "permission_pending"


def evaluate(eff: dict, log_kinds: set, record: dict) -> dict:
    """eff = {profile, setups, activities, photos, ownerConfirmed}; record = {research, interest}."""
    prof = eff.get("profile") or {}
    setups = eff.get("setups") or []
    acts = eff.get("activities") or []
    photos = eff.get("photos") or []
    confirmed = eff.get("ownerConfirmed") or {}
    research = record.get("research") or {}
    onboarding = research.get("onboarding") or {}
    items = list(setups) + list(acts)
    owner_sent = bool((research.get("ownerForm") or {}).get("submittedAt"))     # the owner filled the details form themselves

    phone = _digits(prof.get("phone"))
    phone_ok = bool(phone) and phone[-10:] != PLACEHOLDER_PHONE and research.get("phoneVerified") is not False
    hours_ok = bool(prof.get("open24h")) or (bool(prof.get("openingTime")) and bool(prof.get("closingTime"))
                                              and prof.get("openingTime") != prof.get("closingTime"))
    unpriced = [_item_name(i) for i in items if not _priced(i)]
    incomplete_acts = []
    for a in acts:
        k = a.get("taxonomyKey")
        if k and k != "custom":
            miss = taxonomy.missing_required(k, a.get("attributes") or {})
            if miss:
                incomplete_acts.append(f"{_item_name(a)} ({', '.join(miss)})")

    basic = [
        ("name", "Café name", bool(_s(prof.get("name"))), "contact", "Add the café's name"),
        ("address", "Address", bool(_s(prof.get("addressLine1"))) and bool(_s(prof.get("city"))) and (bool(_s(prof.get("area"))) or bool(_s(prof.get("pincode")))),
         "contact", "Add the street address, city and area"),
        ("maps", "Google Maps link", bool(_s(prof.get("googleMapsUrl"))), "contact", "Paste the café's Google Maps link"),
        ("phone", "Working phone number", phone_ok, "contact",
         "The café phone is missing or marked wrong. Add a number that works"),
        ("hours", "Opening hours", hours_ok, "contact", "Add opening and closing time (different times), or tick open 24 hours"),
        ("inventory", "At least one setup or activity, with its details", any(int(i.get("quantity") or 0) >= 1 for i in items) and not incomplete_acts,
         "inventory", ("Fill in: " + "; ".join(incomplete_acts[:3])) if incomplete_acts else "Add what the café has (PCs, PlayStations, pool…)"),
        ("prices", "A price with a unit for everything", bool(items) and not unpriced, "prices",
         "Add a price and say what it is for (per PC or per player) on: " + ", ".join(unpriced[:4]) if unpriced else "Add prices"),
        ("spoke", "You have spoken to the café", owner_sent or bool(set(SPOKE_KINDS) & log_kinds), "call",
         "Record the call: what happened when you spoke to them"),
    ]

    gaming_pcs = [s for s in setups if s.get("kind") == "pc"]
    consoles = [s for s in setups if s.get("kind") != "pc"]
    usable = [p for p in photos if photo_ok(p)]
    wants = set(confirmed.get("what") or [])
    verified = [
        ("owner_spoke", "The owner spoke to us", owner_sent or bool({"spoke_owner", "interested"} & log_kinds), "call", "Speak to the owner and record it"),
        ("owner_confirmed", "Owner confirmed what they have and the prices",
         {"inventory", "pricing"} <= wants and bool(items) and all((i.get("price") or {}).get("confirmed") for i in items), "prices",
         "Tick 'owner confirmed' on every price and on the inventory"),
        ("gpu", "Graphics card known for every PC",
         all(_s((s.get("specs") or {}).get("gpu")).lower() not in ("", "unknown") for s in gaming_pcs), "inventory",
         "Add the graphics card for every PC group (or ask the owner)"),
        ("console_model", "Exact console model (PS5 Slim, Pro...)",
         all(s.get("kind") != "other_console" for s in consoles), "inventory", "Pick the exact console model"),
        ("photos", "At least 3 photos we may use (one of the place, one of the equipment)",
         len(usable) >= 3 and any(p.get("category") in ("exterior", "interior") for p in usable)
         and any(p.get("category") in ("pc", "playstation", "xbox", "vr", "racing", "other_activity") for p in usable),
         "photos", "Add 3 photos the owner allowed us to use: the outside or inside, and the equipment"),
        ("cover", "A cover photo is chosen", any(p.get("cover") for p in usable), "photos", "Star one photo as the cover"),
    ]

    full = [
        ("wants_bookings", "Owner wants to take bookings on KHEL-O", onboarding.get("wantsBookings") is True, "call",
         "Ask if they want online bookings and tick it"),
        ("owner_email", "Owner's email recorded", bool(_s(onboarding.get("ownerEmail"))), "contact", "Get the owner's email for their login"),
        ("ops_contact", "Day-to-day contact recorded", bool(_s(onboarding.get("opsName"))) and bool(_s(onboarding.get("opsPhone"))),
         "contact", "Add who runs the café day to day and their number"),
        ("founder_call", "Founder spoke to the owner", onboarding.get("founderSpoke") is True, "founder",
         "The founder finishes this (login and going live)"),
    ]

    def level(rows: list) -> dict:
        checks = [{"key": k, "label": lbl, "ok": bool(ok), "fix": fix, "hint": hint} for k, lbl, ok, fix, hint in rows]
        done = sum(1 for c in checks if c["ok"])
        return {"pct": round(100 * done / len(checks)) if checks else 100, "checks": checks, "ready": done == len(checks)}

    levels = {"basic": level(basic), "verified": level(verified), "full": level(full)}
    missing = [{"level": n, **c} for n in ("basic", "verified", "full") for c in levels[n]["checks"] if not c["ok"]]
    return {"levels": levels, "missing": missing, "basicReady": levels["basic"]["ready"],
            "hasUsablePhotos": len(usable) > 0}
