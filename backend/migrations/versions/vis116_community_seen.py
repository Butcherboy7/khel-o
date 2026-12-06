"""Account-level Community red dot

Revision ID: vis116
Revises: vis115
Create Date: 2026-12-06
"""
import sqlalchemy as sa
from alembic import op

revision = 'vis116'
down_revision = 'vis115'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('users', sa.Column('community_seen', sa.String(120), nullable=True))


def downgrade():
    op.drop_column('users', 'community_seen')
