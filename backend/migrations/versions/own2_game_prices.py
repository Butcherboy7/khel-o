"""A setup's own price for a named game (GTA 6 costs more than other games on the same PS5)

Revision ID: own2
Revises: own1
Create Date: 2026-12-23

Adds one column with a default and changes no existing price.
"""
from alembic import op

revision = 'own2'
down_revision = 'own1'
branch_labels = None
depends_on = None


def upgrade():
    op.execute("ALTER TABLE hardware_tiers ADD COLUMN IF NOT EXISTS game_prices json NOT NULL DEFAULT '{}'")


def downgrade():
    op.execute("ALTER TABLE hardware_tiers DROP COLUMN IF EXISTS game_prices")
