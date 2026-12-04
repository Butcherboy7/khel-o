"""Careers: rough location from the visitor's connection, and a Google-verified email flag

Revision ID: vis114
Revises: vis113
Create Date: 2026-12-05
"""
import sqlalchemy as sa
from alembic import op

revision = 'vis114'
down_revision = 'vis113'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('career_visits', sa.Column('geo', sa.String(160), nullable=True))
    op.add_column('career_visits', sa.Column('google_verified', sa.Boolean(), nullable=True))
    op.add_column('job_applications', sa.Column('geo', sa.String(160), nullable=True))
    op.add_column('job_applications', sa.Column('email_verified', sa.Boolean(), nullable=True))


def downgrade():
    op.drop_column('job_applications', 'email_verified')
    op.drop_column('job_applications', 'geo')
    op.drop_column('career_visits', 'google_verified')
    op.drop_column('career_visits', 'geo')
