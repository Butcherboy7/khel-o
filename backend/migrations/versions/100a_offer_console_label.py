"""Slot links remember which exact console the café confirmed

Revision ID: 100a
Revises: 099
Create Date: 2026-11-28
"""
import sqlalchemy as sa
from alembic import op

revision = '100a'
down_revision = '099'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('gta6_slot_offers', sa.Column('console_label', sa.String(60), nullable=True))


def downgrade():
    op.drop_column('gta6_slot_offers', 'console_label')
