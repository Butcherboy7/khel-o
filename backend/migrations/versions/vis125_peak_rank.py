"""Valorant players say their peak rank as well as their current rank

Revision ID: vis125
Revises: vis124
Create Date: 2026-12-12

"""
import sqlalchemy as sa
from alembic import op

revision = 'vis125'
down_revision = 'vis124'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('challenge_players', sa.Column('peak_rank', sa.String(length=20), nullable=True))


def downgrade():
    op.drop_column('challenge_players', 'peak_rank')
