# Intern acquisition desk: build notes (prod241, 2026-12-04)

Spec: `docs/superpowers/specs/2026-12-04-intern-acquisition-workspace-design.md` (in the main checkout, not committed there).

## What shipped
- Role `intern` (enum value, alembic `acq110`, down_revision 103). Intern logs in and lands on `/intern`; admins can open it too.
- Tables `acquisition_records` (stage, interest, research, draft JSON + version, review state, assignment, media log) and `acquisition_tasks` (follow-ups, escalation). `lead_call_logs.meta` JSON column.
- Intern screens: Today (next café, stats), My cafés (filter/search/add with duplicate check), café workspace (call buttons that move the stage, sections A-E, live real `CafeCard` preview, Basic/Verified/Full checklist, history with 1-minute undo, autosave with offline backup and 409 merge), Follow-ups, Help, 5-step tour, Practice Café per intern.
- Founder screens (Admin > Cafés > Acquisition): funnel + needs-attention overview, review queue, per-café diff with publish / request changes / reject, interns table with stats, add intern (temporary password shown once), assign, CSV import (preview first) and export.
- Publishing writes the draft to the live café atomically (profile, setups, activities as hardware tiers, photos). Photos marked "permission pending" are never published. A failed publish changes nothing.
- Existing lead cafés join the programme (unassigned) the first time an admin opens the overview or list.

## Decisions taken without asking
- Interns see only assigned cafés (404, not 403, otherwise). Live (non-lead) cafés are read-only.
- Notes are refused if they look like card/bank/UPI details. No passwords/OTPs are ever stored.
- Old lead desk untouched; call kinds from the new desk mirror into `lead_status` without downgrading.
- The Postgres enum value is added outside the transaction (autocommit block).

## Verification
- 24 new backend tests (core rules, API, publisher, isolation, conflicts, secrets) + 3 vitest tests, all green. Full backend suite: 12 failures, all pre-existing date-dependent tests (identical on the base commit).
- `next build` passes. Clicked through in a real browser against a local stack (SQLite): intern login, call logging, autosave + reload persistence, live preview, admin overview and interns page, narrow-phone layout.
- NOT verified on Postgres in a browser: dev server runs a divergent counter-pos line (alembic 107, no lead desk), so dev was left alone. Migration SQL was rendered offline for Postgres and prod came up healthy with the new tables and enum value.

## Open / next
- Create Shifa's account: Admin > Acquisition > Interns > Add an intern; share the one-time password.
- Dev needs `acq110` merged with the counter-pos line (revision with down_revisions `('107','acq110')`) when counter-pos is merged to main.
- Not built: Playwright e2e of the full acceptance scenario, WhatsApp-sent templates, bulk reassignment by area.
- Rollback: redeploy prod240 (code); tables/enum are additive and harmless. Backup: `/root/khelo-db-backups/prod-pre-acquisition-20261203-2201.dump`.
