"""Careers: the video step (letter sent, link received, founders' ratings)

Revision ID: vis118
Revises: 108
Create Date: 2026-12-07
"""
import sqlalchemy as sa
from alembic import op

revision = 'vis118'
down_revision = '108'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('job_applications', sa.Column('assignment_sent_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('job_applications', sa.Column('video_url', sa.String(400), nullable=True))
    op.add_column('job_applications', sa.Column('video_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('job_applications', sa.Column('video_review', sa.Text(), nullable=True))


def downgrade():
    for c in ('video_review', 'video_at', 'video_url', 'assignment_sent_at'):
        op.drop_column('job_applications', c)
