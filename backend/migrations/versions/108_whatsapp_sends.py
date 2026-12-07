"""WhatsApp sends: who the admin WhatsApp tab has already messaged

Revision ID: 108
Revises: 107
Create Date: 2026-12-07
"""
import sqlalchemy as sa
from alembic import op

revision = '108'
down_revision = '107'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'whatsapp_sends',
        sa.Column('id', sa.Uuid(), primary_key=True),
        sa.Column('segment', sa.String(40), nullable=False),
        sa.Column('phone', sa.String(20), nullable=False),
        sa.Column('user_id', sa.Uuid(), sa.ForeignKey('users.id', ondelete='SET NULL'), nullable=True),
        sa.Column('sent_by', sa.Uuid(), sa.ForeignKey('users.id', ondelete='SET NULL'), nullable=True),
        sa.Column('sent_at', sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint('segment', 'phone', name='uq_whatsapp_sends_segment_phone'),
    )
    op.create_index('ix_whatsapp_sends_segment', 'whatsapp_sends', ['segment'])


def downgrade():
    op.drop_table('whatsapp_sends')
