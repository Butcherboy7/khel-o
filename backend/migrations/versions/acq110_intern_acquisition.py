"""Intern acquisition workspace: intern role, acquisition_records, acquisition_tasks, call-log meta

Revision ID: acq110
Revises: 103
Create Date: 2026-12-04
"""
import sqlalchemy as sa
from alembic import op

revision = 'acq110'
down_revision = '103'
branch_labels = None
depends_on = None


def upgrade():
    # Postgres cannot add an enum value inside a transaction block.
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE userrole ADD VALUE IF NOT EXISTS 'intern'")

    op.add_column('lead_call_logs', sa.Column('meta', sa.JSON(), nullable=True))

    op.create_table(
        'acquisition_records',
        sa.Column('id', sa.Uuid(), primary_key=True),
        sa.Column('cafe_id', sa.Uuid(), sa.ForeignKey('cafes.id', ondelete='CASCADE'), nullable=False, unique=True),
        sa.Column('assigned_to', sa.Uuid(), sa.ForeignKey('users.id'), nullable=True),
        sa.Column('priority', sa.SmallInteger(), nullable=False, server_default='2'),
        sa.Column('stage', sa.String(24), nullable=False, server_default='not_contacted'),
        sa.Column('interest', sa.String(16), nullable=True),
        sa.Column('research', sa.JSON(), nullable=False, server_default='{}'),
        sa.Column('draft', sa.JSON(), nullable=False, server_default='{}'),
        sa.Column('draft_version', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('review_state', sa.String(20), nullable=False, server_default='none'),
        sa.Column('review_notes', sa.JSON(), nullable=False, server_default='[]'),
        sa.Column('submitted_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('reviewed_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('published_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('reviewed_by', sa.Uuid(), sa.ForeignKey('users.id'), nullable=True),
        sa.Column('rejection_reason', sa.String(500), nullable=True),
        sa.Column('owner_feedback', sa.JSON(), nullable=False, server_default='[]'),
        sa.Column('media_log', sa.JSON(), nullable=False, server_default='[]'),
        sa.Column('is_practice', sa.Boolean(), nullable=False, server_default='false'),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column('updated_by', sa.Uuid(), sa.ForeignKey('users.id'), nullable=True),
    )
    op.create_index('ix_acq_records_assigned_stage', 'acquisition_records', ['assigned_to', 'stage'])
    op.create_index('ix_acq_records_stage', 'acquisition_records', ['stage'])
    op.create_index('ix_acq_records_review_state', 'acquisition_records', ['review_state'])

    op.create_table(
        'acquisition_tasks',
        sa.Column('id', sa.Uuid(), primary_key=True),
        sa.Column('cafe_id', sa.Uuid(), sa.ForeignKey('cafes.id', ondelete='CASCADE'), nullable=False),
        sa.Column('assigned_to', sa.Uuid(), sa.ForeignKey('users.id'), nullable=True),
        sa.Column('kind', sa.String(24), nullable=False),
        sa.Column('due_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('status', sa.String(12), nullable=False, server_default='open'),
        sa.Column('note', sa.Text(), nullable=True),
        sa.Column('escalated', sa.Boolean(), nullable=False, server_default='false'),
        sa.Column('created_by', sa.Uuid(), sa.ForeignKey('users.id'), nullable=True),
        sa.Column('completed_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index('ix_acq_tasks_cafe', 'acquisition_tasks', ['cafe_id'])
    op.create_index('ix_acq_tasks_user_due', 'acquisition_tasks', ['assigned_to', 'status', 'due_at'])


def downgrade():
    op.drop_table('acquisition_tasks')
    op.drop_table('acquisition_records')
    op.drop_column('lead_call_logs', 'meta')
    # The 'intern' enum value stays: Postgres cannot drop enum values.
