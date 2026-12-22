"""Join the standalone owner-onboarding migration (own1, used to ship to prod first) with the main line. Changes nothing.

Revision ID: vis133
Revises: vis132, own1
Create Date: 2026-12-22
"""
revision = 'vis133'
down_revision = ('vis132', 'own1')
branch_labels = None
depends_on = None


def upgrade():
    pass


def downgrade():
    pass
