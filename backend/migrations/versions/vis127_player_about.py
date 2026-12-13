"""Sign-up "More about you": where they heard of us, would they recommend KHEL-O, how they'd help

Revision ID: vis127
Revises: vis126
Create Date: 2026-12-14

"""
import sqlalchemy as sa
from alembic import op

revision = 'vis127'
down_revision = 'vis126'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('challenge_players', sa.Column('about', sa.JSON(), nullable=True))


def downgrade():
    op.drop_column('challenge_players', 'about')
