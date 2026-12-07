"""Counter menu: a section (Soup, Pizza, Shakes...) so a long menu can be browsed

Revision ID: 105
Revises: 104
Create Date: 2026-12-01

"""
import sqlalchemy as sa
from alembic import op

revision = '105'
down_revision = '104'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('counter_menu_items', sa.Column('section', sa.String(30), nullable=True))


def downgrade():
    op.drop_column('counter_menu_items', 'section')
