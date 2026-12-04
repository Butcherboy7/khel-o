"""Careers: career_visits (who opened a role, from where) and a résumé fit score on applications

Revision ID: vis112
Revises: car111
Create Date: 2026-12-04
"""
import sqlalchemy as sa
from alembic import op

revision = 'vis112'
down_revision = 'car111'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'career_visits',
        sa.Column('id', sa.Uuid(), primary_key=True),
        sa.Column('role_slug', sa.String(80), nullable=False),
        sa.Column('visitor', sa.String(40), nullable=False),
        sa.Column('first_seen', sa.DateTime(timezone=True), nullable=False),
        sa.Column('last_seen', sa.DateTime(timezone=True), nullable=False),
        sa.Column('opens', sa.Integer(), nullable=False, server_default='1'),
        sa.Column('stage', sa.String(16), nullable=False, server_default='opened'),
        sa.Column('ref', sa.String(80), nullable=True),
        sa.Column('referrer', sa.String(200), nullable=True),
        sa.Column('campaign', sa.String(80), nullable=True),
        sa.Column('device', sa.String(10), nullable=True),
        sa.Column('tz', sa.String(60), nullable=True),
        sa.Column('lang', sa.String(20), nullable=True),
        sa.Column('name', sa.String(120), nullable=True),
        sa.Column('email', sa.String(200), nullable=True),
        sa.Column('phone', sa.String(20), nullable=True),
        sa.Column('filled', sa.Text(), nullable=True),
        sa.UniqueConstraint('role_slug', 'visitor', name='uq_career_visit_role_visitor'),
    )
    op.create_index('ix_career_visits_role_slug', 'career_visits', ['role_slug'])
    op.create_index('ix_career_visits_last_seen', 'career_visits', ['last_seen'])
    op.add_column('job_applications', sa.Column('fit_score', sa.Integer(), nullable=True))
    op.add_column('job_applications', sa.Column('fit_notes', sa.Text(), nullable=True))
    op.add_column('job_applications', sa.Column('visitor', sa.String(40), nullable=True))


def downgrade():
    op.drop_column('job_applications', 'visitor')
    op.drop_column('job_applications', 'fit_notes')
    op.drop_column('job_applications', 'fit_score')
    op.drop_index('ix_career_visits_last_seen', 'career_visits')
    op.drop_index('ix_career_visits_role_slug', 'career_visits')
    op.drop_table('career_visits')
