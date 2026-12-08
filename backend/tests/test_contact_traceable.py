"""Every public form must land somewhere an admin can read: the contact form is stored, listed and alerted."""
from app.models.user import UserRole
from tests.conftest import auth_headers, create_test_user


async def test_contact_message_is_saved_and_admin_can_read_and_close_it(db_session, async_client):
    admin = await create_test_user(db_session, role=UserRole.ADMIN)
    await db_session.commit()
    h = auth_headers(admin)

    r = await async_client.post("/api/v1/contact", json={"name": "FirstGig Team", "email": "a@b.com", "category": "general", "message": "Saw you are hiring for sales."})
    assert r.status_code == 202

    listed = (await async_client.get("/api/v1/admin/contact-messages", headers=h)).json()["data"]
    assert listed["items"][0]["name"] == "FirstGig Team" and listed["items"][0]["status"] == "new"

    mid = listed["items"][0]["id"]
    done = await async_client.patch(f"/api/v1/admin/contact-messages/{mid}", json={"status": "handled"}, headers=h)
    assert done.json()["data"]["status"] == "handled"

    # The bell links to the Contact form tab, and the inbox counts it while it is new.
    inbox = (await async_client.get("/api/v1/admin/inbox", headers=h)).json()["data"]["groups"]
    assert next(g for g in inbox if g["key"] == "contact")["count"] == 0


async def test_honeypot_contact_is_not_stored(db_session, async_client):
    admin = await create_test_user(db_session, role=UserRole.ADMIN)
    await db_session.commit()
    h = auth_headers(admin)
    before = (await async_client.get("/api/v1/admin/contact-messages", headers=h)).json()["data"]["total"]
    await async_client.post("/api/v1/contact", json={"name": "Bot Bot", "email": "a@b.com", "message": "buy cheap things now", "company": "x"})
    assert (await async_client.get("/api/v1/admin/contact-messages", headers=h)).json()["data"]["total"] == before


async def test_public_contact_endpoint_is_not_admin_only(async_client):
    assert (await async_client.get("/api/v1/admin/contact-messages")).status_code in (401, 403)


async def test_admin_badges_count_new_contact_messages(db_session, async_client):
    admin = await create_test_user(db_session, role=UserRole.ADMIN)
    await db_session.commit()
    h = auth_headers(admin)
    before = (await async_client.get("/api/v1/admin/inbox/badges", headers=h)).json()["data"]["counts"].get("/admin/support", 0)
    await async_client.post("/api/v1/contact", json={"name": "Someone Real", "email": "x@y.com", "message": "A real question for the team."})
    after = (await async_client.get("/api/v1/admin/inbox/badges", headers=h)).json()["data"]["counts"]["/admin/support"]
    assert after == before + 1
