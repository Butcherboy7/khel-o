#!/bin/bash
# Deploy the current commit to PROD without GitHub Actions (billing-blocked): ship a git bundle over SSM.
#   bash scripts/ops/deploy_prod.sh <N>      e.g. 65  (previous deploy was prod64)
# Before running: tests green, `next build` passes, work committed. For a new alembic migration,
# take a DB backup first (see docs/DEPLOY-RUNBOOK.md). Run from the repo root in Git Bash.
set -e
N=$1; P=$((N-1))
[ -z "$N" ] && { echo "usage: deploy_prod.sh <N>"; exit 1; }
OPS="$(cd "$(dirname "$0")" && pwd)"
W=$(mktemp -d)
git branch -f prod$N HEAD
git bundle create $W/k.bundle prod$P..prod$N
base64 -w0 $W/k.bundle > $W/k.b64
SIZE=$(wc -c < $W/k.b64)
echo "bundle base64 size: $SIZE"
: > $W/send.sh
if [ "$SIZE" -gt 60000 ]; then
  # SSM command limit (~97KB after ssm.sh base64s it again): send the bundle in 20KB pieces first.
  split -b 20000 -d -a 3 $W/k.b64 $W/chunk_
  echo "printf '' > /tmp/kprod$N.b64" > $W/c0.sh; bash $OPS/ssm.sh $W/c0.sh >/dev/null
  for c in $W/chunk_*; do
    echo "printf %s $(cat $c) >> /tmp/kprod$N.b64" > $W/c.sh
    bash $OPS/ssm.sh $W/c.sh | head -1
  done
else
  echo "printf %s $(cat $W/k.b64) > /tmp/kprod$N.b64" > $W/send.sh
fi
cat >> $W/send.sh <<EOF
set -e
base64 -d /tmp/kprod$N.b64 > /tmp/kprod$N.bundle
git bundle verify /tmp/kprod$N.bundle >/dev/null 2>&1 && echo bundle_ok
cd /opt/khelo-prod
git fetch /tmp/kprod$N.bundle prod$N:refs/remotes/origin/prod$N
# Another session may have deployed since you last rebased: resetting would silently undo its work.
# Stop unless what is running on the server is already part of this deploy (FORCE=1 to override on purpose).
if ! git merge-base --is-ancestor HEAD origin/prod$N; then
  echo "deploy_ABORTED: the server is running \$(git log -1 --oneline) which is not in this deploy."
  echo "Rebase onto it (git fetch; git rebase <that commit>) and run again. Nothing was changed."
  [ "$FORCE" = "1" ] || exit 1
fi
git reset --hard origin/prod$N
git log -1 --oneline
bash scripts/deploy_remote.sh prod > /tmp/prod-deploy.log 2>&1 && echo deploy_ok || { echo deploy_FAILED; grep -n -i error /tmp/prod-deploy.log | tr -cd '[:print:]\n' | head -8; }
rm -f /tmp/kprod*.b64 /tmp/kprod*.bundle
sleep 5
for u in / /login /admin/bookings; do echo "\$u \$(curl -s -o /dev/null -w '%{http_code}' https://khel-o.com\$u)"; done
# The page checks above only prove the website answers. A crashed API (a Python error on startup) shows here.
API=down
for t in 1 2 3 4 5 6 7 8 9 10 11 12; do
  [ "\$(curl -s -o /dev/null -w '%{http_code}' https://khel-o.com/api/v1/reviews/settings)" = "200" ] && { API=up; break; }
  sleep 5
done
if [ "\$API" = "up" ]; then echo "api_OK"; else echo "!!! api_DOWN: the API does not answer after this deploy !!!"; docker logs --tail 25 khel_o_backend 2>&1 | tail -25; fi
docker exec khel_o_postgres sh -c 'psql -U "\$POSTGRES_USER" -d "\$POSTGRES_DB" -tAc "select version_num from alembic_version"'
EOF
bash $OPS/ssm.sh $W/send.sh
rm -rf $W
