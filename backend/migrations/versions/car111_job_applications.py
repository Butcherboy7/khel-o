"""Careers: job_applications (public applications with a private résumé PDF)

Revision ID: car111
Revises: acq110
Create Date: 2026-12-04
"""
import sqlalchemy as sa
from alembic import op

revision = 'car111'
down_revision = 'acq110'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'job_applications',
        sa.Column('id', sa.Uuid(), primary_key=True),
        sa.Column('role_slug', sa.String(80), nullable=False),
        sa.Column('role_title', sa.String(120), nullable=False),
        sa.Column('name', sa.String(120), nullable=False),
        sa.Column('email', sa.String(254), nullable=False),
        sa.Column('phone', sa.String(20), nullable=False),
        sa.Column('city', sa.String(80), nullable=False),
        sa.Column('english_level', sa.String(16), nullable=False),
        sa.Column('hindi_level', sa.String(16), nullable=False),
        sa.Column('knows_telugu', sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column('linkedin_url', sa.String(300), nullable=True),
        sa.Column('why', sa.Text(), nullable=False),
        sa.Column('resume_name', sa.String(200), nullable=False),
        sa.Column('resume_size', sa.Integer(), nullable=False),
        sa.Column('resume_data', sa.LargeBinary(), nullable=False),
        sa.Column('status', sa.String(16), nullable=False, server_default='new'),
        sa.Column('admin_note', sa.Text(), nullable=True),
        sa.Column('source', sa.String(80), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_job_applications_role_slug', 'job_applications', ['role_slug'])
    op.create_index('ix_job_applications_email', 'job_applications', ['email'])
    op.create_index('ix_job_applications_status', 'job_applications', ['status'])


def downgrade():
    op.drop_table('job_applications')
