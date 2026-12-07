"""A pay link can expire: the reservation behind it gives its seat back if nobody pays in time

Revision ID: 107
Revises: 106
Create Date: 2026-12-02

"""
import sqlalchemy as sa
from alembic import op

revision = '107'
down_revision = '106'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('counter_sessions', sa.Column('pay_link_expires_at', sa.DateTime(timezone=True), nullable=True))


def downgrade():
    op.drop_column('counter_sessions', 'pay_link_expires_at')
