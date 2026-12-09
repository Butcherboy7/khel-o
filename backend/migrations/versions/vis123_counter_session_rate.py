"""Counter: an agreed price per hour on a session (influencer codes, friends)

Revision ID: vis123
Revises: vis122
Create Date: 2026-12-09
"""
import sqlalchemy as sa
from alembic import op

revision = 'vis123'
down_revision = 'vis122'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('counter_sessions', sa.Column('rate_per_hour', sa.Numeric(10, 2), nullable=True))
    op.add_column('counter_sessions', sa.Column('rate_reason', sa.String(length=40), nullable=True))


def downgrade():
    op.drop_column('counter_sessions', 'rate_reason')
    op.drop_column('counter_sessions', 'rate_per_hour')
