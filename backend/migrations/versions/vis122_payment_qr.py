"""Owner payout account: the payment QR image an owner uploads

Revision ID: vis122
Revises: vis121
Create Date: 2026-12-08
"""
import sqlalchemy as sa
from alembic import op

revision = 'vis122'
down_revision = 'vis121'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('owner_payout_accounts', sa.Column('payment_qr_url', sa.String(length=600), nullable=True))


def downgrade():
    op.drop_column('owner_payout_accounts', 'payment_qr_url')
