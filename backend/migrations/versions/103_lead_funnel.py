"""Lead funnel: sales profile on lead cafés, slot requests for cafés that have not joined, call log

Revision ID: 103
Revises: 099
Create Date: 2026-11-30
"""
import sqlalchemy as sa
from alembic import op

revision = '103'
down_revision = '100a'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('cafes', sa.Column('lead_status', sa.String(16), nullable=False, server_default='new'))
    op.create_index('ix_cafes_lead_status', 'cafes', ['lead_status'])
    op.add_column('cafes', sa.Column('lead_owner_name', sa.String(120), nullable=True))
    op.add_column('cafes', sa.Column('lead_owner_phone', sa.String(20), nullable=True))
    op.add_column('cafes', sa.Column('lead_instagram', sa.String(80), nullable=True))
    op.add_column('cafes', sa.Column('lead_ig_followers', sa.Integer(), nullable=True))
    op.add_column('cafes', sa.Column('lead_website', sa.String(255), nullable=True))
    op.add_column('cafes', sa.Column('lead_notes', sa.Text(), nullable=True))
    op.add_column('cafes', sa.Column('lead_sources', sa.JSON(), nullable=False, server_default='[]'))
    op.add_column('cafes', sa.Column('lead_rigs_confirmed_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('cafes', sa.Column('lead_games', sa.JSON(), nullable=False, server_default='{}'))
    op.add_column('cafes', sa.Column('lead_last_contacted_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('cafes', sa.Column('lead_next_follow_up', sa.Date(), nullable=True))

    op.create_table(
        'lead_slot_requests',
        sa.Column('id', sa.Uuid(), primary_key=True),
        sa.Column('reference', sa.String(12), nullable=False),
        sa.Column('user_id', sa.Uuid(), sa.ForeignKey('users.id'), nullable=False),
        sa.Column('cafe_id', sa.Uuid(), sa.ForeignKey('cafes.id'), nullable=False),
        sa.Column('tier_id', sa.Uuid(), sa.ForeignKey('hardware_tiers.id'), nullable=True),
        sa.Column('platform_pref', sa.String(12), nullable=False, server_default='any'),
        sa.Column('game', sa.String(40), nullable=True),
        sa.Column('session_date', sa.Date(), nullable=False),
        sa.Column('start_time', sa.Time(), nullable=False),
        sa.Column('hours', sa.Float(), nullable=False),
        sa.Column('seats', sa.Integer(), nullable=False),
        sa.Column('phone', sa.String(20), nullable=True),
        sa.Column('status', sa.String(12), nullable=False, server_default='requested'),
        sa.Column('hold_code', sa.String(10), nullable=True),
        sa.Column('hold_until', sa.DateTime(timezone=True), nullable=True),
        sa.Column('admin_note', sa.Text(), nullable=True),
        sa.Column('suggestion', sa.Text(), nullable=True),
        sa.Column('decided_by', sa.Uuid(), sa.ForeignKey('users.id'), nullable=True),
        sa.Column('decided_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('attended', sa.Boolean(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_lead_slot_requests_reference', 'lead_slot_requests', ['reference'], unique=True)
    op.create_index('ix_lead_slot_requests_user_id', 'lead_slot_requests', ['user_id'])
    op.create_index('ix_lead_slot_requests_cafe_id', 'lead_slot_requests', ['cafe_id'])
    op.create_index('ix_lead_slot_requests_status', 'lead_slot_requests', ['status'])

    op.create_table(
        'lead_call_logs',
        sa.Column('id', sa.Uuid(), primary_key=True),
        sa.Column('cafe_id', sa.Uuid(), sa.ForeignKey('cafes.id', ondelete='CASCADE'), nullable=False),
        sa.Column('admin_id', sa.Uuid(), sa.ForeignKey('users.id'), nullable=True),
        sa.Column('kind', sa.String(20), nullable=False),
        sa.Column('note', sa.Text(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_lead_call_logs_cafe_id', 'lead_call_logs', ['cafe_id'])


def downgrade():
    op.drop_table('lead_call_logs')
    op.drop_table('lead_slot_requests')
    for col in ('lead_next_follow_up', 'lead_last_contacted_at', 'lead_games', 'lead_rigs_confirmed_at', 'lead_sources',
                'lead_notes', 'lead_website', 'lead_ig_followers', 'lead_instagram', 'lead_owner_phone',
                'lead_owner_name'):
        op.drop_column('cafes', col)
    op.drop_index('ix_cafes_lead_status', table_name='cafes')
    op.drop_column('cafes', 'lead_status')
