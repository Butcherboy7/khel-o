"""Careers: public applications with a PDF résumé, and the admin inbox."""
import base64

from sqlalchemy import select

from app.models.job_application import JobApplication
from app.models.user import UserRole
from tests.conftest import auth_headers, create_test_user

URL = "/api/v1/careers/apply"
ADM = "/api/v1/admin/careers"
PDF = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF"


def body(**kw):
    b = {
        "roleSlug": "gaming-cafe-outreach-intern", "name": "Asha Rao", "email": "asha@example.com", "phone": "9876543210",
        "city": "Hyderabad", "englishLevel": "native", "hindiLevel": "fluent", "knowsTelugu": True,
        "why": "I love gaming and I am comfortable on long calls with strangers.",
        "resumeName": "asha-resume.pdf", "resumeBase64": base64.b64encode(PDF).decode(),
    }
    b.update(kw)
    return b


async def test_apply_stores_application_and_admin_can_download_resume(async_client, db_session):
    r = await async_client.post(URL, json=body())
    assert r.status_code == 201, r.text
    row = (await db_session.execute(select(JobApplication))).scalar_one()
    assert row.status == "new" and row.resume_data == PDF and row.phone.endswith("9876543210")
    admin = await create_test_user(db_session, role=UserRole.ADMIN)
    await db_session.commit()
    h = auth_headers(admin, True)
    lst = await async_client.get(ADM, headers=h)
    assert lst.status_code == 200 and lst.json()["data"]["items"][0]["name"] == "Asha Rao"
    assert "resumeData" not in str(lst.json())
    pdf = await async_client.get(f"{ADM}/{row.id}/resume", headers=h)
    assert pdf.status_code == 200 and pdf.content == PDF and pdf.headers["content-type"] == "application/pdf"
    up = await async_client.patch(f"{ADM}/{row.id}", json={"status": "shortlisted", "adminNote": "Great voice"}, headers=h)
    assert up.json()["data"]["status"] == "shortlisted"
    assert up.json()["data"]["whatsappAt"] is None
    wa = await async_client.patch(f"{ADM}/{row.id}", json={"whatsappSent": True}, headers=h)
    assert wa.json()["data"]["whatsappAt"] is not None and wa.json()["data"]["status"] == "shortlisted"
    let = await async_client.get(f"{ADM}/{row.id}/letter", headers=h)
    d = let.json()["data"]
    assert let.status_code == 200 and "Hi Asha," in d["text"] and d["videoPage"] in d["text"] and d["to"] == "asha@example.com"
    assert (await async_client.get(f"{ADM}/{row.id}/letter")).status_code in (401, 403)


async def test_rejects_non_pdf_oversize_and_duplicates(async_client):
    r = await async_client.post(URL, json=body(resumeBase64=base64.b64encode(b"MZ not a pdf at all, sorry").decode()))
    assert r.status_code == 400
    big = base64.b64encode(b"%PDF-" + b"0" * (3 * 1024 * 1024 + 10)).decode()
    assert (await async_client.post(URL, json=body(resumeBase64=big))).status_code in (400, 422)
    assert (await async_client.post(URL, json=body(roleSlug="ceo"))).status_code == 404
    ok = await async_client.post(URL, json=body(email="dup@example.com"))
    assert ok.status_code == 201, ok.text
    assert (await async_client.post(URL, json=body(email="DUP@example.com"))).status_code == 400


async def test_admin_endpoints_need_admin(async_client, db_session):
    assert (await async_client.get(ADM)).status_code in (401, 403)
    user = await create_test_user(db_session, role=UserRole.GAMER)
    await db_session.commit()
    assert (await async_client.get(ADM, headers=auth_headers(user, False))).status_code in (401, 403)


ACT = "/api/v1/careers/activity"


async def _alerts(db_session, admin):
    """Bell rows of this test's admin (every admin gets their own row)."""
    from app.models.notification import Notification
    q = select(Notification).where(Notification.user_id == admin.id).order_by(Notification.created_at)
    return [n.title for n in (await db_session.execute(q)).scalars().all()]


async def test_opening_and_starting_the_form_ping_admins_once_per_visitor(async_client, db_session, monkeypatch):
    from app.api.v1 import careers
    careers._HITS.clear()
    adm = await create_test_user(db_session, role=UserRole.ADMIN)
    await db_session.commit()
    a = {"roleSlug": "gaming-cafe-outreach-intern", "visitor": f"v-{__import__('uuid').uuid4().hex[:10]}", "ref": "com.linkedin.android", "device": "mobile"}
    for _ in range(2):
        assert (await async_client.post(ACT, json={**a, "stage": "opened"})).status_code == 200
        assert (await async_client.post(ACT, json={**a, "stage": "started"})).status_code == 200
    t = await _alerts(db_session, adm)
    assert t.count("Someone opened the Sales & Onboarding Intern job") == 0  # page opens are muted (19 Dec)
    assert t.count("Someone is filling the Sales & Onboarding Intern application") == 1
    # Our own test phones (?internal=1) don't ping on open.
    await async_client.post(ACT, json={**a, "visitor": f"v-{__import__('uuid').uuid4().hex[:10]}", "stage": "opened", "internal": True})
    assert (await _alerts(db_session, adm)).count("Someone opened the Sales & Onboarding Intern job") == 0


async def test_leaving_half_way_pings_with_what_they_typed_and_sends_no_email(async_client, db_session, monkeypatch):
    from app.api.v1 import careers
    careers._HITS.clear()
    sent = []

    async def fake(self, *args):
        sent.append(args)
        return True
    monkeypatch.setattr(careers.NotificationService, "send_career_dropoff", fake)
    adm = await create_test_user(db_session, role=UserRole.ADMIN)
    await db_session.commit()
    a = {"roleSlug": "gaming-cafe-outreach-intern", "visitor": f"v-{__import__('uuid').uuid4().hex[:10]}", "stage": "left", "ref": "linkedin.com",
         "name": "Ravi", "phone": "98480 12345", "email": "ravi@example.com", "filled": ["name", "phone", "email"]}
    assert (await async_client.post(ACT, json=a)).status_code == 200
    assert (await _alerts(db_session, adm)) == ["Ravi didn't finish the Sales & Onboarding Intern application"]
    assert not sent  # no email until someone submits with a résumé
    # Someone who did apply is not reported as a drop-off.
    assert (await async_client.post(URL, json=body(email="asha2@example.com"))).status_code == 201
    await async_client.post(ACT, json={**a, "visitor": f"v-{__import__('uuid').uuid4().hex[:10]}", "email": "asha2@example.com", "name": "Asha"})
    assert not any(x.startswith("Asha didn't") for x in await _alerts(db_session, adm))


async def test_activity_is_capped_and_checks_input(async_client, db_session):
    from app.api.v1 import careers
    careers._HITS.clear()
    import uuid
    stamp = uuid.uuid4().hex[:8]
    adm = await create_test_user(db_session, role=UserRole.ADMIN)
    await db_session.commit()
    for i in range(careers.IP_CAP + 5):
        await async_client.post(ACT, json={"roleSlug": "gaming-cafe-outreach-intern", "visitor": f"spam-{stamp}-{i}", "stage": "started"})
    assert (await _alerts(db_session, adm)).count("Someone is filling the Sales & Onboarding Intern application") == careers.IP_CAP
    bad = await async_client.post(ACT, json={"roleSlug": "gaming-cafe-outreach-intern", "visitor": "<script>", "stage": "opened"})
    assert bad.status_code == 422
    unknown = await async_client.post(ACT, json={"roleSlug": "nope", "visitor": "visitor-1234", "stage": "opened"})
    assert unknown.status_code == 200


ACT = "/api/v1/careers/activity"


async def test_visits_are_stored_once_per_browser_and_linked_to_the_application(async_client, db_session):
    from app.api.v1 import careers as careers_api
    from app.models.career_visit import CareerVisit
    careers_api._HITS.clear()
    base = {"roleSlug": "gaming-cafe-outreach-intern", "visitor": "abc-123-xyz", "ref": "linkedin.com", "device": "mobile", "tz": "Asia/Kolkata", "lang": "en-IN"}
    assert (await async_client.post(ACT, json={**base, "stage": "opened"})).status_code == 200
    assert (await async_client.post(ACT, json={**base, "stage": "opened"})).status_code == 200
    await async_client.post(ACT, json={**base, "stage": "details", "name": "Asha Rao", "email": "Asha@Example.com", "phone": "98765 43210"})
    rows = (await db_session.execute(select(CareerVisit).where(CareerVisit.visitor == "abc-123-xyz"))).scalars().all()
    assert len(rows) == 1 and rows[0].opens == 2 and rows[0].name == "Asha Rao" and rows[0].email == "asha@example.com"
    ok = await async_client.post(URL, json=body(visitor="abc-123-xyz", email="asha.visit@example.com"))
    assert ok.status_code == 201, ok.text
    await db_session.refresh(rows[0])
    assert rows[0].stage == "applied"
    admin = await create_test_user(db_session, role=UserRole.ADMIN)
    await db_session.commit()
    h = auth_headers(admin, True)
    v = (await async_client.get(f"{ADM}/visitors", headers=h)).json()["data"]
    mine = [i for i in v["items"] if i["name"] == "Asha Rao"][0]
    assert mine["source"] == "LinkedIn" and mine["stage"] == "applied"
    a = [i for i in (await async_client.get(ADM, headers=h)).json()["data"]["items"] if i["email"] == "asha.visit@example.com"][0]
    assert isinstance(a["fitScore"], int) and a["fitLabel"] and a["fitNotes"]


def test_fit_score_rewards_cold_calling_and_languages():
    from app.services.resume_fit import score_application
    strong, notes = score_application(text="Telecaller, cold calling, outbound sales intern. Excel. Valorant gamer.", english="native", hindi="fluent", telugu=True, why="x" * 300, linkedin=True, prior=True)
    weak, _ = score_application(text="Painter", english="basic", hindi="basic", telugu=False, why="hi", linkedin=False)
    assert strong >= 70 and weak < 30 and any("cold" in n.lower() for n in notes)


async def test_lead_step_saves_contact_details_and_scores_early(async_client, db_session):
    from app.api.v1 import careers as careers_api
    from app.models.career_visit import CareerVisit
    careers_api._HITS.clear()
    base = {"roleSlug": "gaming-cafe-outreach-intern", "visitor": "lead-1234-abcd", "stage": "lead", "ref": "whatsapp", "device": "mobile",
            "name": "Ravi K", "email": "Ravi@Example.com", "phone": "98480 12345", "city": "Hyderabad", "linkedin": "https://linkedin.com/in/ravi",
            "priorExperience": True, "english": "fluent", "hindi": "native", "telugu": True}
    assert (await async_client.post(ACT, json=base)).status_code == 200
    v = (await db_session.execute(select(CareerVisit).where(CareerVisit.visitor == "lead-1234-abcd"))).scalar_one()
    assert v.stage == "lead" and v.city == "Hyderabad" and v.prior_experience is True and v.email == "ravi@example.com"
    admin = await create_test_user(db_session, role=UserRole.ADMIN)
    await db_session.commit()
    item = [i for i in (await async_client.get(f"{ADM}/visitors", headers=auth_headers(admin, True))).json()["data"]["items"] if i["name"] == "Ravi K"][0]
    assert item["earlyScore"] == 96 and item["linkedin"] and item["priorExperience"] is True


async def test_google_details_fill_and_verify_the_email_and_geo_is_stored(async_client, db_session, monkeypatch):
    from app.api.v1 import careers as careers_api
    from app.models.career_visit import CareerVisit
    from app.services.auth_service import AuthService
    careers_api._HITS.clear()

    async def fake_verify(self, token):
        return {"sub": "1", "email": "Gina@Example.com", "email_verified": "true", "name": "Gina Rao"}

    async def fake_geo(ip):
        return "Hyderabad, Telangana, IN"
    monkeypatch.setattr(AuthService, "verify_google_id_token", fake_verify)
    monkeypatch.setattr(careers_api, "lookup_geo", fake_geo)
    h = {"x-forwarded-for": "49.37.1.2"}
    await async_client.post(ACT, json={"roleSlug": "gaming-cafe-outreach-intern", "visitor": "gina-visit-01", "stage": "opened"}, headers=h)
    g = await async_client.post("/api/v1/careers/google", json={"idToken": "x" * 30, "roleSlug": "gaming-cafe-outreach-intern", "visitor": "gina-visit-01"})
    assert g.status_code == 200 and g.json()["data"] == {"name": "Gina Rao", "email": "gina@example.com"}
    v = (await db_session.execute(select(CareerVisit).where(CareerVisit.visitor == "gina-visit-01"))).scalar_one()
    assert v.google_verified is True and v.geo == "Hyderabad, Telangana, IN"
    ok = await async_client.post(URL, json=body(email="gina@example.com", visitor="gina-visit-01"))
    assert ok.status_code == 201, ok.text
    row = (await db_session.execute(select(JobApplication).where(JobApplication.email == "gina@example.com"))).scalar_one()
    assert row.email_verified is True and row.geo == "Hyderabad, Telangana, IN"


def test_linkedin_links_are_cleaned_whatever_people_paste():
    from app.services.linkedin import clean_linkedin as c
    good = "https://www.linkedin.com/in/asha"
    for raw in ["linkedin.com/in/asha", "www.linkedin.com/in/asha/", "in/asha", "@asha", "https://in.linkedin.com/in/asha?trk=public_profile&originalSubdomain=in",
                "https://www.linkedin.com/in/asha/?utm_source=share&utm_medium=member_android", "My LinkedIn: https://m.linkedin.com/in/asha. thanks"]:
        assert c(raw) == good, raw
    assert c("https://lnkd.in/dAbC12") == "https://lnkd.in/dAbC12" and c("  ") is None


async def test_video_step_token_and_submit(async_client, db_session):
    """The letter's link is signed: a made-up link is refused, the right one takes a Drive link once or again."""
    import uuid as _uuid
    from app.api.v1 import careers as careers_api
    from app.services import career_assignment as ca
    careers_api._HITS.clear()
    aid = _uuid.uuid4()
    assert ca.id_from_token(ca.token_for(aid)) == aid
    assert ca.id_from_token("v" + aid.hex + "0" * 16) is None
    assert ca.clean_video_url("drive.google.com/file/d/abc/view?usp=sharing").startswith("https://drive.google.com/")
    try:
        ca.clean_video_url("not a link")
        raise AssertionError("should refuse")
    except ValueError:
        pass
    bad = await async_client.get("/api/v1/careers/video/" + "v" + aid.hex + "0" * 16)
    assert bad.status_code == 404
    subject, html_body, text = ca.render(type("A", (), {"id": aid, "name": "asha rao", "role_title": "Sales & Onboarding Intern"})())
    assert "Hi Asha," in text and "/careers/video/v" in text and text.count("/careers/video/") == 1 and "KHELO-intern-guide" not in text
    assert "<img" not in html_body and "unsubscribe" not in html_body.lower()


async def test_video_link_is_saved_after_apply(async_client, db_session):
    from app.api.v1 import careers as careers_api
    from app.services import career_assignment as ca
    careers_api._HITS.clear()
    r = await async_client.post(URL, json=body(email="video-step@gmail.com"))
    assert r.status_code == 201, r.text
    row = (await db_session.execute(select(JobApplication).where(JobApplication.email == "video-step@gmail.com"))).scalar_one()
    assert row.assignment_sent_at is None  # the letter goes out an hour later, not at once
    from datetime import datetime, timedelta, timezone
    assert await ca.send_due(db_session) == 0  # too soon
    row.created_at = datetime.now(timezone.utc) - timedelta(minutes=61)
    await db_session.commit()
    assert await ca.send_due(db_session) == 1  # an hour has passed (held outside production, recorded the same)
    assert await ca.send_due(db_session) == 0  # never twice
    await db_session.refresh(row)
    assert row.assignment_sent_at is not None
    tok = ca.token_for(row.id)
    ok = await async_client.post("/api/v1/careers/video", json={"token": tok, "url": "drive.google.com/file/d/xyz/view"})
    assert ok.status_code == 200, ok.text
    await db_session.refresh(row)
    assert row.video_url == "https://drive.google.com/file/d/xyz/view" and row.status == "shortlisted"
    no = await async_client.post("/api/v1/careers/video", json={"token": tok, "url": "hello"})
    assert no.status_code == 400
