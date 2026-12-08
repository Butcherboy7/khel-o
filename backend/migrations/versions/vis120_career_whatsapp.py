"""Careers: when the founder last sent the applicant a WhatsApp from the admin page

Revision ID: vis120
Revises: vis119
Create Date: 2026-12-08
"""
import sqlalchemy as sa
from alembic import op

revision = 'vis120'
down_revision = 'vis119'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('job_applications', sa.Column('whatsapp_at', sa.DateTime(timezone=True), nullable=True))


def downgrade():
    op.drop_column('job_applications', 'whatsapp_at')
