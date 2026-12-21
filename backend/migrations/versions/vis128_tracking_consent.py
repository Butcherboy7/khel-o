"""Tracking consent log: which notice a person saw and whether they opted out

Revision ID: vis128
Revises: vis127
Create Date: 2026-12-21

"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = 'vis128'
down_revision = 'vis127'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'tracking_consent',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column('user_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('status', sa.String(20), nullable=False),
        sa.Column('source', sa.String(20), nullable=False),
        sa.Column('version', sa.String(20), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_tracking_consent_user_created', 'tracking_consent', ['user_id', 'created_at'])


def downgrade():
    op.drop_index('ix_tracking_consent_user_created', table_name='tracking_consent')
    op.drop_table('tracking_consent')
