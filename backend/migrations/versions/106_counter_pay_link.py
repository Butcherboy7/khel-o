"""Counter reservation <-> Khelo booking: a reservation the café sent a pay link for becomes the paid booking

Revision ID: 106
Revises: 105
Create Date: 2026-12-02

"""
import sqlalchemy as sa
from alembic import op

revision = '106'
down_revision = '105'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('counter_sessions', sa.Column('linked_booking_id', sa.Uuid(), sa.ForeignKey('bookings.id', ondelete='SET NULL'), nullable=True))


def downgrade():
    op.drop_column('counter_sessions', 'linked_booking_id')
