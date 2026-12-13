"""One-question product feedback from players ("one thing you'd love to see")

Revision ID: vis126
Revises: vis125
Create Date: 2026-12-14

"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = 'vis126'
down_revision = 'vis125'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'product_feedback',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column('user_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('text', sa.String(length=300), nullable=False),
        sa.Column('source', sa.String(length=40), nullable=False, server_default='booking_pass'),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
    )
    op.create_index('ix_product_feedback_user_id', 'product_feedback', ['user_id'])
    op.create_index('ix_product_feedback_created_at', 'product_feedback', ['created_at'])


def downgrade():
    op.drop_index('ix_product_feedback_created_at', table_name='product_feedback')
    op.drop_index('ix_product_feedback_user_id', table_name='product_feedback')
    op.drop_table('product_feedback')
