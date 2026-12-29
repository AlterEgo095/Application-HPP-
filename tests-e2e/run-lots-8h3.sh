#!/bin/bash
# Orchestrateur e2e 8H-3 — sous-lots fins + serveur frais entre chaque lot
# (mitigation INC-8H-2 renforcée : OOM dev server constaté en lot de 11 specs)
cd /home/z/my-project
TOTAL_PASS=0; TOTAL_FAIL=0; LOT_RESULTS=""

ensure_server() {
  # tue tout restant sur 3000 puis relance frais
  local pids
  pids=$(ss -tlnp 2>/dev/null | grep ':3000' | grep -oE 'pid=[0-9]+' | cut -d= -f2 | sort -u)
  for p in $pids; do kill -9 "$p" 2>/dev/null; done
  pkill -9 -f "next dev" 2>/dev/null; pkill -9 -f "next-server" 2>/dev/null
  sleep 3
  setsid nohup bun run dev > /tmp/dev-lots.log 2>&1 < /dev/null &
  disown
  for i in $(seq 1 40); do
    if curl -sf http://127.0.0.1:3000/api/health > /dev/null 2>&1; then return 0; fi
    sleep 3
  done
  echo "[lots] ❌ serveur injoignable après 40 tentatives"; return 1
}

run_lot() {
  local label="$1"; shift
  echo "[lots] ═══ LOT $label : $* ═══"
  ensure_server || { LOT_RESULTS="$LOT_RESULTS\n$label: SERVER_DOWN"; TOTAL_FAIL=$((TOTAL_FAIL+999)); return; }
  sleep 3
  npx playwright test "$@" > "/tmp/pw-lot-$label.log" 2>&1
  local code=$?
  local summary
  summary=$(grep -E "[0-9]+ passed|failed" "/tmp/pw-lot-$label.log" | tail -2 | tr '\n' ' ')
  echo "[lots] LOT $label exit=$code · $summary"
  LOT_RESULTS="$LOT_RESULTS\n$label: exit=$code ($summary)"
  if [ $code -ne 0 ]; then TOTAL_FAIL=$((TOTAL_FAIL+1)); else TOTAL_PASS=$((TOTAL_PASS+1)); fi
  # purge mémoire chromium
  sleep 5
}

run_lot A tests-e2e/01-golden-path.spec.ts tests-e2e/02-dedupe.spec.ts tests-e2e/03-fiche-notes-tags-followups.spec.ts
run_lot B tests-e2e/04-merge-preview-bulk-export.spec.ts tests-e2e/05-offline-isolation.spec.ts
run_lot C tests-e2e/06-rbac-isolation-matrix.spec.ts
run_lot D tests-e2e/07-admin-staff.spec.ts tests-e2e/08-admin-audit.spec.ts
run_lot E tests-e2e/09-admin-settings.spec.ts tests-e2e/10-admin-reports.spec.ts tests-e2e/11-admin-system.spec.ts
run_lot F tests-e2e/21-emails-8g.spec.ts tests-e2e/22-search-8g.spec.ts tests-e2e/23-notes-collab-8g.spec.ts
run_lot G tests-e2e/24-consent-assistant-8d.spec.ts tests-e2e/25-offline-8h1.spec.ts tests-e2e/26-calendar-8h2.spec.ts

echo ""
echo "[lots] ══════════════════════════════════"
echo -e "[lots] RÉSULTATS :$LOT_RESULTS"
echo "[lots] Lots verts : $TOTAL_PASS / 7 · lots en échec : $TOTAL_FAIL"
echo "[lots] ══════════════════════════════════"
