"""Review sentiment + event subject, blocked-attempt counts, review asks

Revision ID: vis117
Revises: vis116
Create Date: 2026-12-06
"""
import sqlalchemy as sa
from alembic import op

revision = 'vis117'
down_revision = 'vis116'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('reviews', sa.Column('sentiment', sa.String(10), nullable=True))
    op.add_column('reviews', sa.Column('subject', sa.String(60), nullable=True))
    op.create_index('ix_reviews_sentiment', 'reviews', ['sentiment'])
    op.create_index('ix_reviews_subject', 'reviews', ['subject'])
    # Label what is already there, from the stars alone (words are read from now on).
    op.execute("UPDATE reviews SET sentiment = CASE WHEN rating >= 4 THEN 'positive' WHEN rating = 3 THEN 'neutral' ELSE 'negative' END WHERE sentiment IS NULL")
    op.create_table(
        'review_blocked_attempts',
        sa.Column('id', sa.Uuid(), primary_key=True),
        sa.Column('cafe_id', sa.Uuid(), sa.ForeignKey('cafes.id', ondelete='SET NULL'), nullable=True),
        sa.Column('subject', sa.String(60), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_review_blocked_attempts_cafe_id', 'review_blocked_attempts', ['cafe_id'])
    op.create_index('ix_review_blocked_attempts_subject', 'review_blocked_attempts', ['subject'])
    op.create_table(
        'review_asks',
        sa.Column('id', sa.Uuid(), primary_key=True),
        sa.Column('cafe_id', sa.Uuid(), sa.ForeignKey('cafes.id', ondelete='CASCADE'), nullable=True),
        sa.Column('subject', sa.String(60), nullable=True),
        sa.Column('user_id', sa.Uuid(), sa.ForeignKey('users.id', ondelete='SET NULL'), nullable=True),
        sa.Column('phone', sa.String(20), nullable=False),
        sa.Column('asked_by', sa.Uuid(), sa.ForeignKey('users.id', ondelete='SET NULL'), nullable=True),
        sa.Column('asked_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_review_asks_cafe_id', 'review_asks', ['cafe_id'])
    op.create_index('ix_review_asks_subject', 'review_asks', ['subject'])
    op.create_index('ix_review_asks_user_id', 'review_asks', ['user_id'])


def downgrade():
    op.drop_table('review_asks')
    op.drop_table('review_blocked_attempts')
    op.drop_index('ix_reviews_subject', 'reviews')
    op.drop_index('ix_reviews_sentiment', 'reviews')
    op.drop_column('reviews', 'subject')
    op.drop_column('reviews', 'sentiment')
