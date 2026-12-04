"""Careers: what a visitor tells us before the résumé (city, LinkedIn, prior experience, languages)

Revision ID: vis113
Revises: vis112
Create Date: 2026-12-05
"""
import sqlalchemy as sa
from alembic import op

revision = 'vis113'
down_revision = 'vis112'
branch_labels = None
depends_on = None


def upgrade():
    for name, col in (
        ('city', sa.String(80)), ('linkedin', sa.String(300)), ('prior_experience', sa.Boolean()),
        ('english', sa.String(16)), ('hindi', sa.String(16)), ('telugu', sa.Boolean()),
    ):
        op.add_column('career_visits', sa.Column(name, col, nullable=True))
    op.add_column('job_applications', sa.Column('prior_experience', sa.Boolean(), nullable=True))


def downgrade():
    op.drop_column('job_applications', 'prior_experience')
    for name in ('telugu', 'hindi', 'english', 'prior_experience', 'linkedin', 'city'):
        op.drop_column('career_visits', name)
