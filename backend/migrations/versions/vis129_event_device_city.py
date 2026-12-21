"""analytics_events: device + city as real columns, and a per-user timeline index

Revision ID: vis129
Revises: vis128
Create Date: 2026-12-21

"""
import sqlalchemy as sa
from alembic import op

revision = 'vis129'
down_revision = 'vis128'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('analytics_events', sa.Column('device', sa.String(12), nullable=True))
    op.add_column('analytics_events', sa.Column('city', sa.String(100), nullable=True))
    op.create_index('ix_analytics_events_user_created', 'analytics_events', ['user_id', 'created_at'])


def downgrade():
    op.drop_index('ix_analytics_events_user_created', table_name='analytics_events')
    op.drop_column('analytics_events', 'city')
    op.drop_column('analytics_events', 'device')
