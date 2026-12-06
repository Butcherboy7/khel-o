"""Next-tournament interest list

Revision ID: vis115
Revises: vis114
Create Date: 2026-12-06
"""
import sqlalchemy as sa
from alembic import op

revision = 'vis115'
down_revision = 'vis114'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'tournament_interest',
        sa.Column('id', sa.Uuid(), primary_key=True),
        sa.Column('user_id', sa.Uuid(), sa.ForeignKey('users.id', ondelete='SET NULL'), nullable=True),
        sa.Column('device_id', sa.String(64), nullable=True),
        sa.Column('email', sa.String(254), nullable=True),
        sa.Column('phone', sa.String(20), nullable=True),
        sa.Column('game', sa.String(40), nullable=False),
        sa.Column('source', sa.String(60), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_tournament_interest_user_id', 'tournament_interest', ['user_id'])
    op.create_index('ix_tournament_interest_device_id', 'tournament_interest', ['device_id'])
    op.create_index('ix_tournament_interest_email', 'tournament_interest', ['email'])
    op.create_index('ix_tournament_interest_phone', 'tournament_interest', ['phone'])
    op.create_index('ix_tournament_interest_game', 'tournament_interest', ['game'])


def downgrade():
    op.drop_table('tournament_interest')
