"""Table linking a café to its management software (CafeSynk). Adds only.

Revision ID: vis135
Revises: vis134
Create Date: 2026-12-25
"""
from alembic import op
import sqlalchemy as sa

revision = 'vis135'
down_revision = 'vis134'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'cafe_integrations',
        sa.Column('id', sa.Uuid(), primary_key=True),
        sa.Column('cafe_id', sa.Uuid(), sa.ForeignKey('cafes.id', ondelete='CASCADE'), nullable=False, unique=True),
        sa.Column('provider', sa.String(20), nullable=False),
        sa.Column('base_url', sa.String(200), nullable=False),
        sa.Column('api_key_encrypted', sa.Text(), nullable=False),
        sa.Column('tier_id', sa.Uuid(), sa.ForeignKey('hardware_tiers.id', ondelete='CASCADE'), nullable=False),
        sa.Column('enabled', sa.Boolean(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    )


def downgrade():
    op.drop_table('cafe_integrations')
