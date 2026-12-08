"""Contact form messages are stored (they were only emailed)

Revision ID: vis118
Revises: vis117
Create Date: 2026-12-08
"""
import sqlalchemy as sa
from alembic import op

revision = 'vis118'
down_revision = 'vis117'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'contact_messages',
        sa.Column('id', sa.Uuid(), primary_key=True),
        sa.Column('name', sa.String(120), nullable=False),
        sa.Column('email', sa.String(254), nullable=False),
        sa.Column('category', sa.String(40), nullable=False),
        sa.Column('message', sa.Text(), nullable=False),
        sa.Column('status', sa.String(12), nullable=False, server_default='new'),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_contact_messages_status', 'contact_messages', ['status'])


def downgrade():
    op.drop_index('ix_contact_messages_status', table_name='contact_messages')
    op.drop_table('contact_messages')
