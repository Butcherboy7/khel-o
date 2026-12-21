"""Post-booking nudge answers: what people play, with whom, snacks, when

Revision ID: vis131
Revises: vis130
Create Date: 2026-12-21

"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = 'vis131'
down_revision = 'vis130'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'user_prefs_answers',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column('user_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('question_key', sa.String(40), nullable=False),
        sa.Column('booking_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('bookings.id', ondelete='SET NULL'), nullable=True),
        sa.Column('answer', sa.JSON(), nullable=False),
        sa.Column('skipped', sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint('user_id', 'question_key', name='uq_prefs_user_question'),
        sa.UniqueConstraint('booking_id', name='uq_prefs_booking'),
    )
    op.create_index('ix_user_prefs_answers_user_id', 'user_prefs_answers', ['user_id'])


def downgrade():
    op.drop_index('ix_user_prefs_answers_user_id', table_name='user_prefs_answers')
    op.drop_table('user_prefs_answers')
