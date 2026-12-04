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
    assert t.count("Someone opened the Outreach Intern job") == 1
    assert t.count("Someone is filling the Outreach Intern application") == 1
    # Our own test phones (?internal=1) don't ping on open.
    await async_client.post(ACT, json={**a, "visitor": f"v-{__import__('uuid').uuid4().hex[:10]}", "stage": "opened", "internal": True})
    assert (await _alerts(db_session, adm)).count("Someone opened the Outreach Intern job") == 1


async def test_leaving_half_way_pings_with_what_they_typed_and_emails(async_client, db_session, monkeypatch):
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
    assert (await _alerts(db_session, adm)) == ["Ravi didn't finish the Outreach Intern application"]
    assert sent and sent[0][1] == "Gaming Café Outreach Intern" and sent[0][2] == "Ravi"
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
        await async_client.post(ACT, json={"roleSlug": "gaming-cafe-outreach-intern", "visitor": f"spam-{stamp}-{i}", "stage": "opened"})
    assert (await _alerts(db_session, adm)).count("Someone opened the Outreach Intern job") == careers.IP_CAP
    bad = await async_client.post(ACT, json={"roleSlug": "gaming-cafe-outreach-intern", "visitor": "<script>", "stage": "opened"})
    assert bad.status_code == 422
    unknown = await async_client.post(ACT, json={"roleSlug": "nope", "visitor": "visitor-1234", "stage": "opened"})
    assert unknown.status_code == 200
