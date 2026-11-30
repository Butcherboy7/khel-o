"""Counter: event holds, and who an advance reservation is for

Revision ID: 102
Revises: 101
Create Date: 2026-12-01

"""
import sqlalchemy as sa
from alembic import op

revision = '102'
down_revision = '101'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('counter_sessions', sa.Column('reserved_for', sa.String(12), nullable=True))
    op.create_table(
        'counter_holds',
        sa.Column('id', sa.Uuid(), primary_key=True),
        sa.Column('group_id', sa.Uuid(), nullable=False),
        sa.Column('cafe_id', sa.Uuid(), sa.ForeignKey('cafes.id', ondelete='CASCADE'), nullable=False),
        sa.Column('tier_id', sa.Uuid(), sa.ForeignKey('hardware_tiers.id'), nullable=False),
        sa.Column('machine_nos', sa.JSON(), nullable=True),
        sa.Column('seats', sa.Integer(), nullable=False),
        sa.Column('hold_date', sa.Date(), nullable=False),
        sa.Column('start_time', sa.Time(), nullable=False),
        sa.Column('end_time', sa.Time(), nullable=False),
        sa.Column('reason', sa.String(80), nullable=False),
        sa.Column('show_public', sa.Boolean(), nullable=False, server_default='true'),
        sa.Column('status', sa.String(10), nullable=False, server_default='active'),
        sa.Column('created_by', sa.Uuid(), sa.ForeignKey('users.id')),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_counter_holds_group_id', 'counter_holds', ['group_id'])
    op.create_index('ix_counter_holds_tier_date', 'counter_holds', ['tier_id', 'hold_date'])


def downgrade():
    op.drop_index('ix_counter_holds_tier_date', table_name='counter_holds')
    op.drop_index('ix_counter_holds_group_id', table_name='counter_holds')
    op.drop_table('counter_holds')
    op.drop_column('counter_sessions', 'reserved_for')
