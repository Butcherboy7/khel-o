"""Counter: the café's own menu (name and price), for the food and drinks sale sheet

Revision ID: 104
Revises: 102
Create Date: 2026-12-01

"""
import sqlalchemy as sa
from alembic import op

revision = '104'
down_revision = '102'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'counter_menu_items',
        sa.Column('id', sa.Uuid(), primary_key=True),
        sa.Column('cafe_id', sa.Uuid(), sa.ForeignKey('cafes.id', ondelete='CASCADE'), nullable=False),
        sa.Column('name', sa.String(60), nullable=False),
        sa.Column('price', sa.Numeric(10, 2), nullable=False),
        sa.Column('category', sa.String(20), nullable=False, server_default='food'),
        sa.Column('is_active', sa.Boolean(), nullable=False, server_default='true'),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index('ix_counter_menu_cafe', 'counter_menu_items', ['cafe_id', 'is_active'])


def downgrade():
    op.drop_index('ix_counter_menu_cafe', table_name='counter_menu_items')
    op.drop_table('counter_menu_items')
