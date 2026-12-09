"""An open ("until they leave") walk-in can say when they will leave, so Khelo can show the seat free after that

Revision ID: vis124
Revises: vis123
Create Date: 2026-12-07

"""
import sqlalchemy as sa
from alembic import op

revision = 'vis124'
down_revision = 'vis123'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('counter_sessions', sa.Column('leave_by', sa.Time(), nullable=True))


def downgrade():
    op.drop_column('counter_sessions', 'leave_by')
