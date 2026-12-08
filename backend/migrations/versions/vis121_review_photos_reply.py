"""Reviews: photos; review asks: what the person replied on WhatsApp

Revision ID: vis121
Revises: vis120
Create Date: 2026-12-08
"""
import sqlalchemy as sa
from alembic import op

revision = 'vis121'
down_revision = 'vis120'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('reviews', sa.Column('photos', sa.JSON(), nullable=True))
    op.add_column('review_asks', sa.Column('reply_note', sa.Text(), nullable=True))
    op.add_column('review_asks', sa.Column('replied_at', sa.DateTime(timezone=True), nullable=True))


def downgrade():
    op.drop_column('review_asks', 'replied_at')
    op.drop_column('review_asks', 'reply_note')
    op.drop_column('reviews', 'photos')
