"""Owner onboarding: who applied (self vs intern), the signed-in claimant, handover time, café time-of-day prices

Revision ID: own1
Revises: vis127
Create Date: 2026-12-22

The same (idempotent) columns as vis132, but straight after vis127, so owner onboarding can go to prod without the
behaviour-tracking migrations vis128-131. vis133 joins the two lines again.
"""
from alembic import op

revision = 'own1'
down_revision = 'vis127'
branch_labels = None
depends_on = None


def upgrade():
    op.execute("ALTER TABLE acquisition_records ADD COLUMN IF NOT EXISTS source varchar(12) NOT NULL DEFAULT 'intern'")
    op.execute("ALTER TABLE acquisition_records ADD COLUMN IF NOT EXISTS claimant_user_id uuid")
    op.execute("ALTER TABLE acquisition_records ADD COLUMN IF NOT EXISTS claimed_at timestamptz")
    op.execute("ALTER TABLE acquisition_records ADD COLUMN IF NOT EXISTS handed_over_at timestamptz")
    op.execute("DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_acq_claimant') THEN "
               "ALTER TABLE acquisition_records ADD CONSTRAINT fk_acq_claimant FOREIGN KEY (claimant_user_id) REFERENCES users(id); END IF; END $$")
    op.execute("CREATE INDEX IF NOT EXISTS ix_acq_claimant ON acquisition_records (claimant_user_id)")
    op.execute("ALTER TABLE cafes ADD COLUMN IF NOT EXISTS time_prices json")


def downgrade():
    op.execute("ALTER TABLE cafes DROP COLUMN IF EXISTS time_prices")
    op.execute("DROP INDEX IF EXISTS ix_acq_claimant")
    op.execute("ALTER TABLE acquisition_records DROP CONSTRAINT IF EXISTS fk_acq_claimant")
    for c in ("handed_over_at", "claimed_at", "claimant_user_id", "source"):
        op.execute(f"ALTER TABLE acquisition_records DROP COLUMN IF EXISTS {c}")
