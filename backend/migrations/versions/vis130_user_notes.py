"""Admin notes on a user: what they said on calls

Revision ID: vis130
Revises: vis129
Create Date: 2026-12-21

"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = 'vis130'
down_revision = 'vis129'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'user_notes',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column('user_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('author_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('users.id'), nullable=False),
        sa.Column('body', sa.Text(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_user_notes_user_created', 'user_notes', ['user_id', 'created_at'])


def downgrade():
    op.drop_index('ix_user_notes_user_created', table_name='user_notes')
    op.drop_table('user_notes')
