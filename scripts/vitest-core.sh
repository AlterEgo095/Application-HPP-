#!/usr/bin/env bash
# Vitest « cœur » — baseline D-P8J-2 : 30 fichiers (archive src-pre-phase8), 441 tests.
# Usage : bash scripts/vitest-core.sh   (DB de test : db/test-custom.db, voir tests-unit/setup.ts)
set -euo pipefail
cd "$(dirname "$0")/.."
export HPP_AUTH_SECRET="${HPP_AUTH_SECRET:-$(openssl rand -hex 32)}"
FILES=(
  audit-viewer auth claims-messages client-merge commerce company-settings csv dedupe
  documents followup format hardening message-attachments notes offline pipeline-transitions
  preview-scope profile-security push-wiring push rate-limit rbac reports sequence shipments
  staff system tags timeline webauthn ai-assistant-8k-b2
)
paths=(); for f in "${FILES[@]}"; do paths+=("tests-unit/$f.test.ts"); done
exec npx vitest run "${paths[@]}" "$@"
