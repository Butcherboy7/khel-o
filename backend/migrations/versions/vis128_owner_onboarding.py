"""Owner onboarding: who applied (self vs intern), the signed-in claimant, handover time, café time-of-day prices

Revision ID: vis128
Revises: vis127
Create Date: 2026-12-21

"""
import sqlalchemy as sa
from alembic import op

revision = 'vis128'
down_revision = 'vis127'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('acquisition_records', sa.Column('source', sa.String(12), nullable=False, server_default='intern'))
    op.add_column('acquisition_records', sa.Column('claimant_user_id', sa.Uuid(), nullable=True))
    op.add_column('acquisition_records', sa.Column('claimed_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('acquisition_records', sa.Column('handed_over_at', sa.DateTime(timezone=True), nullable=True))
    op.create_foreign_key('fk_acq_claimant', 'acquisition_records', 'users', ['claimant_user_id'], ['id'])
    op.create_index('ix_acq_claimant', 'acquisition_records', ['claimant_user_id'])
    op.add_column('cafes', sa.Column('time_prices', sa.JSON(), nullable=True))


def downgrade():
    op.drop_column('cafes', 'time_prices')
    op.drop_index('ix_acq_claimant', table_name='acquisition_records')
    op.drop_constraint('fk_acq_claimant', 'acquisition_records', type_='foreignkey')
    op.drop_column('acquisition_records', 'handed_over_at')
    op.drop_column('acquisition_records', 'claimed_at')
    op.drop_column('acquisition_records', 'claimant_user_id')
    op.drop_column('acquisition_records', 'source')
