"""Pure rules of the intern acquisition workspace: pipeline stage and listing readiness."""
from app.services.acquisition_readiness import evaluate
from app.services.acquisition_stage import compute_stage, mirror_lead_status


def stage(**kw):
    base = dict(review_state="none", interest=None, research={}, log_kinds_newest_first=[], open_callback=False,
                basic_ready=False, has_usable_photos=False)
    base.update(kw)
    return compute_stage(**base)


def test_default_and_research():
    assert stage() == "not_contacted"
    assert stage(research={"mapsChecked": True, "instagramChecked": True, "hoursFound": True}) == "research_done"


def test_contact_stages():
    assert stage(log_kinds_newest_first=["no_answer"]) == "no_answer"
    assert stage(log_kinds_newest_first=["busy", "no_answer"]) == "no_answer"
    assert stage(log_kinds_newest_first=["call_back"], open_callback=True) == "call_back"
    assert stage(log_kinds_newest_first=["no_answer", "spoke_staff"]) == "contacted"   # reached once, so not "no answer"
    assert stage(log_kinds_newest_first=["note"]) == "not_contacted"


def test_interest_and_readiness_stages():
    assert stage(interest="interested") == "info_pending"
    assert stage(interest="maybe") == "neutral"                       # not a yes: never "Interested, info pending"
    assert stage(interest="maybe", basic_ready=True, has_usable_photos=True) == "neutral"
    assert mirror_lead_status("neutral", "interested") == "contacted"
    assert stage(interest="interested", basic_ready=True) == "awaiting_photos"
    assert stage(interest="interested", basic_ready=True, has_usable_photos=True) == "info_collected"
    assert stage(interest="not_interested") == "not_interested"


def test_review_states_win():
    assert stage(review_state="submitted", interest="interested") == "ready_for_review"
    assert stage(review_state="changes_requested") == "changes_requested"
    assert stage(review_state="published", interest="not_interested") == "published"


def test_lead_status_mirror_never_downgrades():
    assert mirror_lead_status("no_answer", "new") == "contacted"
    assert mirror_lead_status("info_collected", "contacted") == "interested"
    assert mirror_lead_status("not_interested", "interested") == "declined"
    assert mirror_lead_status("not_contacted", "joined") == "joined"
    assert mirror_lead_status("published", "interested") == "interested"
    assert mirror_lead_status("contacted", "onboarding") == "onboarding"


def _eff(**kw):
    prof = {"name": "ABC", "addressLine1": "1 Rd", "city": "Hyd", "area": "Kompally", "googleMapsUrl": "https://maps.app.goo.gl/x",
            "phone": "+919876543210", "openingTime": "10:00", "closingTime": "23:00"}
    pc = {"key": "a", "kind": "pc", "quantity": 10, "specs": {"gpu": "RTX 3060"}, "price": {"amount": 80, "unit": "per_setup_hour", "confirmed": True}}
    e = {"profile": prof, "setups": [pc], "activities": [], "photos": [], "ownerConfirmed": {}}
    e.update(kw)
    return e


def test_basic_ready_without_photos_or_xbox():
    r = evaluate(_eff(), {"spoke_owner"}, {})
    assert r["basicReady"] and r["levels"]["basic"]["pct"] == 100
    assert not r["levels"]["verified"]["ready"]          # photos and confirmation still missing
    assert r["levels"]["full"]["pct"] == 0


def test_basic_needs_unit_phone_hours_and_a_call():
    e = _eff()
    e["setups"][0]["price"] = {"amount": 80, "unit": None}
    r = evaluate(e, {"spoke_owner"}, {})
    assert not r["basicReady"] and any(m["key"] == "prices" for m in r["missing"])
    e = _eff()
    e["profile"]["phone"] = "0000000000"
    assert not evaluate(e, {"spoke_owner"}, {})["basicReady"]
    assert not evaluate(_eff(), {"spoke_owner"}, {"research": {"phoneVerified": False}})["basicReady"]
    e = _eff()
    e["profile"].pop("openingTime")
    assert not evaluate(e, {"spoke_owner"}, {})["basicReady"]
    e["profile"]["open24h"] = True
    assert evaluate(e, {"spoke_owner"}, {})["basicReady"]
    assert not evaluate(_eff(), set(), {})["basicReady"]                   # nobody has spoken to the café


def test_pool_needs_its_required_details():
    e = _eff(activities=[{"key": "p", "taxonomyKey": "pool", "quantity": 1, "attributes": {}, "price": {"amount": 150, "unit": "per_hour"}}])
    r = evaluate(e, {"spoke_owner"}, {})
    assert not r["basicReady"]
    e["activities"][0]["attributes"] = {"players_max": 4}
    assert evaluate(e, {"spoke_owner"}, {})["basicReady"]


def test_verified_rules_and_pending_photos_do_not_count():
    photos = [{"url": "a", "category": "exterior", "source": "owner_provided", "cover": True},
              {"url": "b", "category": "pc", "source": "owner_provided"},
              {"url": "c", "category": "pc", "source": "permission_pending"}]
    e = _eff(photos=photos, ownerConfirmed={"what": ["inventory", "pricing"]})
    r = evaluate(e, {"spoke_owner"}, {})
    assert not r["levels"]["verified"]["ready"]                           # only 2 usable photos
    photos[2]["source"] = "owner_provided"
    r = evaluate(e, {"spoke_owner"}, {})
    assert r["levels"]["verified"]["ready"] and r["levels"]["verified"]["pct"] == 100


def test_unknown_gpu_blocks_verified_only():
    e = _eff()
    e["setups"][0]["specs"] = {"gpu": "Unknown"}
    r = evaluate(e, {"spoke_owner"}, {})
    assert r["basicReady"]
    assert any(m["key"] == "gpu" for m in r["missing"])


def test_full_level_is_founders():
    r = evaluate(_eff(), {"spoke_owner"}, {"research": {"onboarding": {"wantsBookings": True, "ownerEmail": "o@x.com", "opsName": "Ravi", "opsPhone": "98"}}})
    assert r["levels"]["full"]["pct"] == 75
    assert [m["key"] for m in r["missing"] if m["level"] == "full"] == ["founder_call"]
