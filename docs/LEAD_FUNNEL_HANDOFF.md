# Lead funnel (feat/lead-funnel): coordination notes

Held, NOT deployed. Deploy only when the founder says "push it to production".

## Migration
`103_lead_funnel.py` (down_revision '099'). Other branches also fork from 099
(`100` merge in the valorant checkout, `100a` seo-prod, `101` counter-pos). Whoever
deploys later must repoint `down_revision` to the then-current head (or add a merge
revision) before `alembic upgrade head`. Check `alembic heads` shows ONE head.

## Files other branches may touch
- `frontend/src/components/layout/AdminShell.tsx` (nav: Inbox, Outreach + waiting badge)
- `frontend/src/app/(customer)/cafe/[id]/CafeDetailClient.tsx` (lead CTA, sticky bar)
- `frontend/src/lib/adminFind/registry.ts`, `backend/app/api/v1/router.py`, `backend/app/models/cafe.py`
Resolve conflicts by keeping both sides.

## Data
`backend/data/lead_cafes/*.json` research, `scripts/import_lead_cafes.py --apply` to load.
