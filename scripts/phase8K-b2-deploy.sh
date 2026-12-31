#!/usr/bin/env bash
# =============================================================================
# phase8K-B2-deploy.sh — Batch 2 : IA streaming SSE + markdown (P0-3)
# Dérivé de phase8K-b1-deploy.sh (même séquence ; pré-vol attendu = phase8K-B1,
# backups nommés *-8KB2, smoke 31 pts, SW v4 inchangé, rollback auto).
# (s'exécute SUR le VPS ; artefact standalone complet + node_modules)
#
# Usage :
#   EXPECTED_SHA='<sha256>' bash phase8K-b2-deploy.sh /home/aenews/hpp-phase8K-B2-<ts>.tar.gz
#
# Séquence : pré-vol -> backup T0 (mv, instantané) -> extraction + gates ->
# swap sibling -> HPP_COMMIT=phase8K-B2 + pm2 save -> smoke 31 points -> bilan.
# Toute gate critique échouée = ABORT + rollback automatique (standalone B1).
#
# INVARIANTS : QR scellé 20232949…16a3f6f3 intact · DB inchangée (0 migration)
#              · rate limit 10/min conservé · audit metadata-only conservé
#              · 0 PII au LLM conservé · OPERATIONS 403 conservé
#              · kill switch HPP_AI_STREAM=off → bloc JSON (rollback à chaud)
#              · NVIDIA_API_KEY jamais loggée.
# =============================================================================
set -uo pipefail
set +x

APP_DIR="${APP_DIR:-/opt/HPP-APP}"
DB_PATH="${DB_PATH:-$APP_DIR/db/custom.db}"
STANDALONE_DIR="${STANDALONE_DIR:-$APP_DIR/.next/standalone}"
BACKUP_DIR="${BACKUP_DIR:-/opt/backups/hpp}"
LOG_DIR="${LOG_DIR:-$APP_DIR/logs}"
QR_DB="${QR_DB:-/opt/HPP-QR/data/hpp.db}"
QR_SEAL="${QR_SEAL:-2023294953ac0b0963c493e652d3f7fe361134c51fc7fe17bf60163216a3f6f3}"
PDF_CHECK="${PDF_CHECK:-$APP_DIR/invoices/2026/0001.pdf}"
EXPECTED_PRE="${EXPECTED_PRE:-phase8K-B1}"   # prod actuelle = phase8K-B1
NEW_COMMIT="phase8K-B2"
BASE="http://127.0.0.1:3008"
NODE22="/home/aenews/node22/bin/node"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
RPT="$LOG_DIR/phase8KB2-$TS"
TARBALL="${1:-}"
EXPECTED_SHA="${EXPECTED_SHA:-}"

[[ -f "$TARBALL" ]] || { echo "ABORT : tarball absent : $TARBALL"; exit 1; }
[[ -n "$EXPECTED_SHA" ]] || { echo "ABORT : EXPECTED_SHA manquant"; exit 1; }
mkdir -p "$BACKUP_DIR" "$RPT"

PASS=0; FAIL=0; FAILED_POINTS=""
info() { echo "[deploy8KB2] $*"; }
ok()   { echo "[deploy8KB2] OK  $*"; }
warn() { echo "[deploy8KB2] WARN $*"; }
die()  { echo "[deploy8KB2] ABORT : $*" >&2; exit 1; }
smoke() {
  local n="$1" label="$2" fn="$3"
  if "$fn"; then PASS=$((PASS+1)); ok "SMOKE $n/31 $label"
  else FAIL=$((FAIL+1)); FAILED_POINTS="$FAILED_POINTS $n"; echo "[deploy8KB2] FAIL SMOKE $n/31 $label"; fi
  return 0
}

BACKUP_STANDALONE="$BACKUP_DIR/hpp-standalone-pre8KB2-$TS"
DB_BACKUP="$BACKUP_DIR/custom.db-pre-phase8KB2-$TS"

rollback() {
  echo "[deploy8KB2] ROLLBACK — raison : ${ROLLBACK_REASON:-gate échouée}"
  if [[ -d "$STANDALONE_DIR" && -d "$BACKUP_STANDALONE" ]]; then
    rm -rf "$STANDALONE_DIR.rollback-$$"
    mv "$STANDALONE_DIR" "$STANDALONE_DIR.rollback-$$" \
      && mv "$BACKUP_STANDALONE" "$STANDALONE_DIR" \
      && ok "standalone B1 restauré (mv)"
  fi
  if [[ -f "$DB_BACKUP" ]]; then
    sqlite3 "$DB_PATH" ".restore '$DB_BACKUP'" 2>/dev/null && ok "DB restaurée" || true
  fi
  "$NODE22" -e "
    const fs=require('fs');const p='$APP_DIR/ecosystem.config.cjs';
    let s=fs.readFileSync(p,'utf8');
    s=s.replace(/HPP_COMMIT: '[^']*'/,\"HPP_COMMIT: '$EXPECTED_PRE'\");
    fs.writeFileSync(p,s);" 2>/dev/null || true
  HPP_COMMIT="$EXPECTED_PRE" pm2 restart hpp-app --update-env 2>/dev/null || pm2 restart hpp-app || true
  pm2 save >/dev/null 2>&1 || true
  sleep 3
  local c="?"
  c="$(curl -sf "$BASE/api/health" | jq -r .commit 2>/dev/null || echo '?')"
  warn "Rollback terminé — health commit : $c (attendu $EXPECTED_PRE)"
}

# ---------- 1. PRÉ-VOL ----------
info "=== PRE-VOL ==="
for c in curl jq sqlite3 sha256sum pm2 tar; do command -v "$c" >/dev/null || die "binaire manquant : $c"; done
[[ -x "$NODE22" ]] || die "node22 absent : $NODE22"
ok "binaires OK"

ART_SHA="$(sha256sum "$TARBALL" | cut -d' ' -f1)"
[[ "$ART_SHA" == "$EXPECTED_SHA" ]] || die "sha256 artefact INVALIDE ($ART_SHA != $EXPECTED_SHA)"
ok "sha256 artefact vérifié ($EXPECTED_SHA)"

DISK_GB="$(df --output=avail -BG /opt | tail -1 | tr -dc '0-9')"
[[ "$DISK_GB" -ge 5 ]] || die "disque insuffisant : ${DISK_GB}GB < 5GB"
ok "disque : ${DISK_GB}GB >= 5GB"

PRE_COMMIT="$(curl -sf "$BASE/api/health" | jq -r .commit 2>/dev/null || echo 'unreachable')"
[[ "$PRE_COMMIT" == "$EXPECTED_PRE" ]] || die "health actuel = $PRE_COMMIT != $EXPECTED_PRE"
ok "health pré-déploiement : commit=$PRE_COMMIT"

QR_SHA_BEFORE="$(sha256sum "$QR_DB" | cut -d' ' -f1)"
[[ "$QR_SHA_BEFORE" == "$QR_SEAL" ]] || die "QR scellé DÉJÀ MODIFIÉ avant déploiement"
ok "QR scellé AVANT : ${QR_SHA_BEFORE:0:8}…"

ERR_LINES_BEFORE="$(wc -l < "$LOG_DIR/error.log" 2>/dev/null || echo 0)"
[[ -d "$STANDALONE_DIR" ]] || die "standalone actuel absent"
ok "standalone actuel présent (phase $PRE_COMMIT) · error.log lignes=$ERR_LINES_BEFORE"

PDF_FILE="$PDF_CHECK"
[[ -f "$PDF_FILE" ]] || PDF_FILE="$(find /opt/HPP-APP -maxdepth 4 -name '*.pdf' -not -path '*/node_modules/*' 2>/dev/null | head -1)"
PDF_BASE_SHA="$(sha256sum "$PDF_FILE" 2>/dev/null | cut -d' ' -f1 || true)"
ok "PDF seal : $PDF_FILE (${PDF_BASE_SHA:0:8}… — invariance avant/après)"

# ---------- 2. BACKUP T0 ----------
info "=== BACKUP T0 ==="
rm -rf "$APP_DIR"/.next/standalone.rollback-* "$APP_DIR"/.next/standalone-8KB1-* 2>/dev/null || true
sqlite3 "$DB_PATH" ".backup '$DB_BACKUP'" || die "backup DB échoué"
INTEGRITY="$(sqlite3 "$DB_BACKUP" "PRAGMA integrity_check;" 2>/dev/null || echo '?')"
[[ "$INTEGRITY" == "ok" ]] || die "integrity_check DB backup : $INTEGRITY"
ok "DB backup : $DB_BACKUP (integrity ok)"
mv "$STANDALONE_DIR" "$BACKUP_STANDALONE" || die "mv standalone -> backup échoué"
ok "standalone B1 déplacé : $BACKUP_STANDALONE"

# ---------- 3. EXTRACTION + SWAP ----------
info "=== EXTRACTION ==="
NEW_DIR="$APP_DIR/.next/standalone-8KB2-$TS"
mkdir -p "$NEW_DIR"
tar -xzf "$TARBALL" -C "$NEW_DIR" || { ROLLBACK_REASON="extraction échouée"; rollback; die "extraction tarball échouée"; }
[[ -f "$NEW_DIR/server.js" ]] || { ROLLBACK_REASON="server.js absent"; mv "$BACKUP_STANDALONE" "$STANDALONE_DIR"; die "server.js absent du tarball"; }
ok "extraction OK ($(du -sh "$NEW_DIR" | cut -f1))"

info "=== SWAP ==="
mv "$NEW_DIR" "$STANDALONE_DIR" || { ROLLBACK_REASON="swap échoué"; mv "$BACKUP_STANDALONE" "$STANDALONE_DIR"; die "swap échoué"; }
"$NODE22" -e "
  const fs=require('fs');const p='$APP_DIR/ecosystem.config.cjs';
  let s=fs.readFileSync(p,'utf8');
  s=s.replace(/HPP_COMMIT: '[^']*'/,\"HPP_COMMIT: '$NEW_COMMIT'\");
  fs.writeFileSync(p,s);" || warn "patch HPP_COMMIT ecosystem échoué (pm2 --update-env retentera)"
# Recharge l'env COMPLET de l'ecosystem (jamais affiché) puis restart --update-env.
"$NODE22" -e "
  const c=require('$APP_DIR/ecosystem.config.cjs');
  const a=(c.apps||[]).find(x=>x.name==='hpp-app')||c.apps[0];
  const env=a.env||{};
  for (const [k,v] of Object.entries(env)) {
    if (k==='HPP_COMMIT') continue;
    process.stdout.write('export '+k+'='+JSON.stringify(String(v))+'\n');
  }
" > "$RPT/env.sh" 2>/dev/null || warn "dump env ecosystem échoué"
[[ -f "$RPT/env.sh" ]] && chmod 600 "$RPT/env.sh"
[[ "$(grep -c "HPP_COMMIT: '$NEW_COMMIT'" "$APP_DIR/ecosystem.config.cjs")" -eq 1 ]] || warn "injection ecosystem HPP_COMMIT échouée"
# Recharge AUSSI /opt/HPP-APP/.env (NVIDIA_API_KEY, VAPID, SMTP…) pour que --update-env
# transmette l'env complet au processus (jamais affiché).
set -a; [[ -f "$RPT/env.sh" ]] && source "$RPT/env.sh"; [[ -f "$APP_DIR/.env" ]] && source "$APP_DIR/.env"; set +a
echo "[deploy8KB2] env chargé : $(env | grep -cE '^(NVIDIA_API_KEY|HPP_VAPID_PRIVATE|HPP_AUTH_SECRET)=')/3 secrets présents dans l'env du restart"
HPP_COMMIT="$NEW_COMMIT" pm2 restart hpp-app --update-env 2>/dev/null || pm2 restart hpp-app || { ROLLBACK_REASON="pm2 restart échoué"; rollback; die "pm2 restart échoué"; }
rm -f "$RPT/env.sh"
pm2 save >/dev/null 2>&1 || true
sleep 4
COMMIT_NOW="$(curl -sf "$BASE/api/health" | jq -r .commit 2>/dev/null || echo '?')"
[[ "$COMMIT_NOW" == "$NEW_COMMIT" ]] || { ROLLBACK_REASON="health commit=$COMMIT_NOW != $NEW_COMMIT (env non rechargé)"; rollback; die "health commit=$COMMIT_NOW != $NEW_COMMIT"; }
ok "swap + pm2 restart effectués (health commit=$COMMIT_NOW)"

# ---------- 4. SMOKE 31 POINTS ----------
info "=== SMOKE 31 POINTS ==="
check_1()  { [[ "$(curl -sf "$BASE/api/health" | jq -r .commit 2>/dev/null)" == "$NEW_COMMIT" ]]; }
check_2()  { [[ "$(curl -sf "$BASE/api/health" | jq -r .db 2>/dev/null)" == "up" ]]; }
check_3()  { [[ "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/")" == "200" ]]; }
check_4()  { local h; h="$(curl -s "$BASE/")"; grep -q "Espace Client" <<<"$h" && grep -q "Espace Équipe HPP" <<<"$h" && ! grep -q "Dubaï" <<<"$h" && ! grep -q "Demander un devis" <<<"$h"; }
check_5()  { [[ "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/login")" == "200" ]]; }
check_6()  { [[ "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/register")" == "200" ]]; }
check_7()  { [[ "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/services")" == "200" ]]; }
check_8()  { [[ "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/contact")" == "200" ]]; }
check_9()  { [[ "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/legal")" == "200" ]]; }
check_10() { local c; c="$(curl -s -o /dev/null -w '%{http_code}' "$BASE/gestion/dashboard")"; [[ "$c" == "200" || "$c" == "307" || "$c" == "302" ]]; }
check_11() { local c; c="$(curl -s -o /dev/null -w '%{http_code}' "$BASE/portail/home")"; [[ "$c" == "200" || "$c" == "307" || "$c" == "302" ]]; }
check_12() { local c; c="$(curl -s -o /dev/null -w '%{http_code}' "$BASE/gestion/containers")"; [[ "$c" == "200" || "$c" == "307" || "$c" == "302" ]]; }
check_13() { local c; c="$(curl -s -o /dev/null -w '%{http_code}' "$BASE/gestion/calendar")"; [[ "$c" == "200" || "$c" == "307" || "$c" == "302" ]]; }
check_14() { local c; c="$(curl -s -o /dev/null -w '%{http_code}' "$BASE/gestion/emails")"; [[ "$c" == "200" || "$c" == "307" || "$c" == "302" ]]; }
check_15() { local c; c="$(curl -s -o /dev/null -w '%{http_code}' "$BASE/portail/profile/consent")"; [[ "$c" == "200" || "$c" == "307" || "$c" == "302" ]]; }
check_16() { [[ "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/route-inexistante-8j")" == "404" ]]; }
check_17() { [[ "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/favicon-64.png")" == "200" ]]; }
check_18() { [[ "$(sha256sum "$QR_DB" | cut -d' ' -f1)" == "$QR_SEAL" ]]; }
check_19() { local d; d="$(wc -l < "$LOG_DIR/error.log" 2>/dev/null || echo 0)"; [[ "$d" -le $((ERR_LINES_BEFORE + 2)) ]]; }
check_20() { pm2 describe hpp-app 2>/dev/null | grep -q "online"; }
# --- Points 21-24 (correctif landing) ---
check_21() { local h; h="$(curl -s "$BASE/")"; grep -q 'href="/login?tab=client"' <<<"$h" && grep -q 'href="/login?tab=staff"' <<<"$h"; }
check_22() { local h; h="$(curl -s "$BASE/")"; grep -q 'href="https://qr.hpph.net"' <<<"$h" && grep -q "rel=\"noopener noreferrer\"" <<<"$h"; }
check_23() { local h; h="$(curl -s "$BASE/login?tab=staff")"; grep -q 'aria-selected="true"[^>]*>Équipe HPP' <<<"$h"; }
check_24() { local h; h="$(curl -s "$BASE/login?tab=client")"; grep -q 'aria-selected="true"[^>]*>Client' <<<"$h"; }
# --- Points 25-29 (8J-sécurité : auth + cache) ---
check_25() { local c; c="$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' "$BASE/gestion/dashboard")"; [[ "$c" == 307\ *login* ]]; }
check_26() { local c; c="$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' "$BASE/portail/home")"; [[ "$c" == 307\ *login* ]]; }
check_27() { [[ "$(curl -s -o /dev/null -w '%{http_code}' -H 'Accept: application/json' "$BASE/api/gestion/clients")" == "401" ]]; }
check_28() { [[ "$(curl -s -o /dev/null -w '%{http_code}' -H 'Accept: application/json' "$BASE/api/portail/me")" == "401" ]]; }
check_29() { curl -sI "$BASE/gestion/dashboard" | grep -qi "cache-control:.*no-store" && curl -s "$BASE/sw.js" | grep -q "hpp-sw-v4"; }
# --- Points 30-31 (INC-8J-SEC-2 : complétude des assets statiques référencés) ---
check_30() {
  local missing=0 a
  while read -r a; do
    [[ -z "$a" ]] && continue
    local code; code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$BASE$a")"
    [[ "$code" == "200" ]] || { missing=$((missing+1)); echo "  ASSET $code $a" >&2; }
  done < <(curl -s "$BASE/" | grep -oE '/_next/static/(chunks|css|media)/[^" >]*\.(js|css|woff2?)' | sort -u)
  [[ "$missing" -eq 0 ]]
}
check_31() { local a; a="$(curl -s "$BASE/" | grep -oE '/_next/static/media/[^"]*\.woff2' | head -1)"; [[ -n "$a" ]] || return 1; curl -sI --max-time 20 "$BASE$a" | head -1 | grep -q " 200"; }

smoke 1  "health commit=phase8K-B2"        check_1
smoke 2  "health db=up"                 check_2
smoke 3  "/ 200"                        check_3
smoke 4  "/ = page d entrée (0 marketing)" check_4
smoke 5  "/login 200"                   check_5
smoke 6  "/register 200"                check_6
smoke 7  "/services 200"                check_7
smoke 8  "/contact 200"                 check_8
smoke 9  "/legal 200"                   check_9
smoke 10 "/gestion/dashboard"           check_10
smoke 11 "/portail/home"                check_11
smoke 12 "/gestion/containers"          check_12
smoke 13 "/gestion/calendar"            check_13
smoke 14 "/gestion/emails"              check_14
smoke 15 "/portail/profile/consent"     check_15
smoke 16 "404 custom"                   check_16
smoke 17 "favicon-64 200"               check_17
smoke 18 "QR scellé intact"             check_18
smoke 19 "error.log stable"             check_19
smoke 20 "hpp-app online"               check_20
smoke 21 "/ cartes Client+Équipe → /login?tab=" check_21
smoke 22 "/ lien qr.hpph.net (noopener)" check_22
smoke 23 "/login?tab=staff présélectionné" check_23
smoke 24 "/login?tab=client présélectionné" check_24
smoke 25 "/gestion/dashboard sans cookie → 307 /login" check_25
smoke 26 "/portail/home sans cookie → 307 /login" check_26
smoke 27 "/api/gestion/clients sans cookie → 401" check_27
smoke 28 "/api/portail/me sans cookie → 401" check_28
smoke 29 "pages protégées no-store + sw.js v4" check_29
smoke 30 "tous les assets référencés par / → 200" check_30
smoke 31 "police Geist (woff2) → 200" check_31

QR_SHA_AFTER="$(sha256sum "$QR_DB" | cut -d' ' -f1)"
PDF_SHA_AFTER="$(sha256sum "$PDF_FILE" 2>/dev/null | cut -d' ' -f1 || true)"

# ---------- 5. BILAN ----------
echo ""
info "=== BILAN ==="
info "SMOKE : $PASS/31 PASS · $FAIL FAIL ($FAILED_POINTS)"
info "QR scellé AVANT : $QR_SHA_BEFORE"
info "QR scellé APRÈS : $QR_SHA_AFTER"
[[ "$QR_SHA_AFTER" == "$QR_SEAL" ]] || warn "QR scellé MODIFIÉ !"
[[ "$PDF_SHA_AFTER" == "$PDF_BASE_SHA" ]] || warn "PDF modifié !"
info "Rapport : $RPT"

CRITICAL_FAIL=0
for n in 1 2 3 4 9 16 18 19 20 21 22 23 24 25 26 27 28 29 30 31; do [[ " $FAILED_POINTS " == *" $n "* ]] && CRITICAL_FAIL=1; done
if [[ $CRITICAL_FAIL -eq 1 ]]; then
  ROLLBACK_REASON="smoke critique échoué ($FAILED_POINTS)"
  rollback
  echo "[deploy8KB2] VERDICT : ROLLBACK EFFECTUÉ — prod restaurée en $EXPECTED_PRE"
  exit 1
fi
if [[ $FAIL -gt 4 ]]; then
  ROLLBACK_REASON="trop d'échecs smoke ($FAIL/31)"
  rollback
  echo "[deploy8KB2] VERDICT : ROLLBACK EFFECTUÉ — prod restaurée en $EXPECTED_PRE"
  exit 1
fi

cat > "$BACKUP_DIR/ROLLBACK_8K_B2.md" <<EOF
# ROLLBACK phase8K-B2 ($TS)
- Standalone B1 : $BACKUP_STANDALONE
- DB backup : $DB_BACKUP (integrity ok)
- Procédure :
  1) pm2 stop hpp-app
  2) rm -rf $STANDALONE_DIR && mv $BACKUP_STANDALONE $STANDALONE_DIR
  3) sqlite3 $DB_PATH ".restore '$DB_BACKUP'"
  4) sed -i "s/HPP_COMMIT: 'phase8K-B2'/HPP_COMMIT: 'phase8K-B1'/" $APP_DIR/ecosystem.config.cjs
  5) pm2 restart hpp-app --update-env && pm2 save
  6) curl -s $BASE/api/health  # attendu phase8K-B1
- Kill switch IA (rollback à chaud sans redeploy) :
  HPP_AI_STREAM=off dans /opt/HPP-APP/.env + pm2 restart hpp-app --update-env
  (→ réponses IA en bloc JSON, mode non-streaming)
EOF
ok "procédure rollback écrite : $BACKUP_DIR/ROLLBACK_8K_B2.md"
echo "[deploy8KB2] VERDICT : DÉPLOIEMENT phase8K-B2 OK ($PASS/31 smoke)"
exit 0
