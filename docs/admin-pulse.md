# Admin Pulse (private founder feed)

`GET /api/v1/admin/pulse?limit=20&since=<ISO time>` returns `{ items, counts }`: new bookings,
cancellations, payment success/failure, new venues, support tickets and new users, newest first
(max 50), plus today's counts (IST day). Read-only, built from existing tables.

## Who can read it
Only a user who is **an admin AND listed in `PULSE_ALLOWED_USER_IDS`**. Everyone else (anonymous,
customers, owners, other admins) gets a plain `404`. If the variable is unset or empty, nobody can.
Responses are `Cache-Control: private, no-store`, limited to 30 requests/minute per user, and show
only first names + city (phone/email are never returned; ticket subjects are scrubbed).

## Server setup
In the server's prod env file add one line, then restart the backend:

    PULSE_ALLOWED_USER_IDS=<your user id>

Several people: comma-separated. Your **email address also works** in place of the id.

## Find your user id
- Browser: sign in on khel-o.com, open DevTools > Network, click the `me` request (`/api/v1/auth/me`), copy `id`.
- or Admin > Users, open your own row.
- or on the server: `select id from users where email = 'you@example.com';`

## Desktop widget (Rainmeter)
Skin: `Documents\Rainmeter\Skins\Aesthetic\Pulse`
1. Run `khelo-login.ps1` once in a terminal (skip if the Alerts skin is already signed in: both skins
   share the DPAPI-encrypted refresh token in `%APPDATA%\KheloDesk`; password is never saved).
2. Refresh all skins in Rainmeter and load `Aesthetic\Pulse\Pulse.ini`.
3. The daemon polls every 60 s. Statuses shown on the card: "Not signed in", "Sign in again",
   "Offline - showing last data", "Pulse is not enabled for this account" (env var not set / wrong id).
Click an event row to open it on khel-o.com.
