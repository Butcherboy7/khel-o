"""Counter (POS): walk-in sessions, counter sales, nightly close

Revision ID: 101
Revises: 099
Create Date: 2026-11-30

Numbered 101 so it does not collide with the referrals merge migration (100) that lives on
feat/referrals. If both land, add an empty merge revision whose down_revision is the tuple of both heads.
"""
import sqlalchemy as sa
from alembic import op

revision = '101'
down_revision = '099'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'counter_sessions',
        sa.Column('id', sa.Uuid(), primary_key=True),
        sa.Column('cafe_id', sa.Uuid(), sa.ForeignKey('cafes.id', ondelete='CASCADE'), nullable=False),
        sa.Column('tier_id', sa.Uuid(), sa.ForeignKey('hardware_tiers.id'), nullable=False),
        sa.Column('machine_no', sa.Integer(), nullable=False),
        sa.Column('guest_name', sa.String(80)),
        sa.Column('guest_phone', sa.String(15)),
        sa.Column('session_date', sa.Date(), nullable=False),
        sa.Column('start_time', sa.Time(), nullable=False),
        sa.Column('end_time', sa.Time(), nullable=False),
        sa.Column('kind', sa.String(10), nullable=False, server_default='timed'),
        sa.Column('status', sa.String(12), nullable=False, server_default='playing'),
        sa.Column('planned_minutes', sa.Integer()),
        sa.Column('started_at', sa.DateTime(timezone=True)),
        sa.Column('ended_at', sa.DateTime(timezone=True)),
        sa.Column('controllers', sa.Integer(), nullable=False, server_default='1'),
        sa.Column('bill_amount', sa.Numeric(10, 2)),
        sa.Column('discount_amount', sa.Numeric(10, 2), nullable=False, server_default='0'),
        sa.Column('discount_reason', sa.String(120)),
        sa.Column('payments', sa.JSON(), nullable=False),
        sa.Column('created_by', sa.Uuid(), sa.ForeignKey('users.id')),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_counter_sessions_tier_id', 'counter_sessions', ['tier_id'])
    op.create_index('ix_counter_sessions_cafe_date', 'counter_sessions', ['cafe_id', 'session_date'])
    op.create_table(
        'counter_sales',
        sa.Column('id', sa.Uuid(), primary_key=True),
        sa.Column('cafe_id', sa.Uuid(), sa.ForeignKey('cafes.id', ondelete='CASCADE'), nullable=False),
        sa.Column('sale_date', sa.Date(), nullable=False),
        sa.Column('category', sa.String(20), nullable=False),
        sa.Column('amount', sa.Numeric(10, 2), nullable=False),
        sa.Column('mode', sa.String(10), nullable=False),
        sa.Column('note', sa.String(120)),
        sa.Column('cancelled', sa.Boolean(), nullable=False, server_default='false'),
        sa.Column('created_by', sa.Uuid(), sa.ForeignKey('users.id')),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_counter_sales_cafe_date', 'counter_sales', ['cafe_id', 'sale_date'])
    op.create_table(
        'counter_day_closes',
        sa.Column('id', sa.Uuid(), primary_key=True),
        sa.Column('cafe_id', sa.Uuid(), sa.ForeignKey('cafes.id', ondelete='CASCADE'), nullable=False),
        sa.Column('close_date', sa.Date(), nullable=False),
        sa.Column('counted_cash', sa.Numeric(10, 2), nullable=False),
        sa.Column('expected_cash', sa.Numeric(10, 2), nullable=False),
        sa.Column('note', sa.Text()),
        sa.Column('closed_by', sa.Uuid(), sa.ForeignKey('users.id')),
        sa.Column('closed_at', sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint('cafe_id', 'close_date', name='uq_counter_day_close'),
    )


def downgrade():
    op.drop_table('counter_day_closes')
    op.drop_index('ix_counter_sales_cafe_date', table_name='counter_sales')
    op.drop_table('counter_sales')
    op.drop_index('ix_counter_sessions_cafe_date', table_name='counter_sessions')
    op.drop_index('ix_counter_sessions_tier_id', table_name='counter_sessions')
    op.drop_table('counter_sessions')
