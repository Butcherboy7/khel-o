#!/bin/bash
# Install the intern-letter cron on the prod box.
#   AWS_PROFILE=khelo bash scripts/ops/install_career_cron.sh
set -e
OPS="$(cd "$(dirname "$0")" && pwd)"
W=$(mktemp)
cat > $W <<EOT
printf %s $(base64 -w0 "$OPS/../../deploy/cron/khelo-career-letters") | base64 -d > /etc/cron.d/khelo-career-letters
chmod 644 /etc/cron.d/khelo-career-letters
tail -1 /etc/cron.d/khelo-career-letters
docker exec -e PYTHONPATH=/app khel_o_backend python scripts/run_career_letters.py 2>&1 | tail -5
EOT
bash $OPS/ssm.sh $W
