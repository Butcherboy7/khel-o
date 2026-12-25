"""Ask-first switch per café, and how many people a slot request is for

Revision ID: vis135
Revises: vis134
Create Date: 2026-12-25

A café with ask_first on is never booked straight away: the player asks, an admin checks with the café and allows it.
New cafés start with it on. Cafés already taking bookings (XQZ included) keep booking the way they do today.
"""
from alembic import op

revision = 'vis135'
down_revision = 'vis134'
branch_labels = None
depends_on = None


def upgrade():
    op.execute("ALTER TABLE cafes ADD COLUMN IF NOT EXISTS ask_first boolean NOT NULL DEFAULT true")
    op.execute("UPDATE cafes SET ask_first = false WHERE is_lead_listing = false AND verification_status::text ILIKE 'verified'")
    op.execute("ALTER TABLE gta6_slot_requests ADD COLUMN IF NOT EXISTS players integer")


def downgrade():
    op.execute("ALTER TABLE gta6_slot_requests DROP COLUMN IF EXISTS players")
    op.execute("ALTER TABLE cafes DROP COLUMN IF EXISTS ask_first")
