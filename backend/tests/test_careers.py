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
