#!/bin/bash
# Wrapper SSH HPP — exige VPS_PASS dans l'env (jamais commité) et délègue à ssh_run.py.
# Usage : VPS_PASS='...' deploy-vps/vps.sh "<label>" <<'EOS'
#           echo "commandes"
#         EOS
set -euo pipefail
cd "$(dirname "$0")/.."
export VPS_PASS="${VPS_PASS:?VPS_PASS requis via env (jamais commité)}"
PY="${PYTHON:-python3}"
"$PY" -c 'import paramiko' 2>/dev/null || PY=/home/z/.venv/bin/python3
exec "$PY" deploy-vps/ssh_run.py "$@"
