#!/usr/bin/env bash
# Fix-loop gate for dairis. Exit 0 only when every non-skipped lane passes.
# Usage: ./.fixloop/verify.sh [--changed <files...>] [--baseline]
set -uo pipefail
cd "$(dirname "$0")/.."
BASELINE=0
for a in "$@"; do [ "$a" = "--baseline" ] && BASELINE=1; done
OUT=$(mktemp -d)
fail=0
lane() { # name, command
  local name=$1; shift
  if "$@" >"$OUT/$name.log" 2>&1; then echo "PASS $name"; else echo "FAIL $name"; tail -40 "$OUT/$name.log"; fail=1; fi
}
lane typecheck pnpm -s typecheck
lane db_reset pnpm -s db:reset
lane unit pnpm -s test
lane web_build pnpm -s --filter @dairis/web build
if [ -d tests/e2e ] && ls tests/e2e/*.spec.ts >/dev/null 2>&1; then
  lane e2e pnpm -s e2e
else
  echo "SKIP e2e (no tests/e2e yet)"
fi
echo "SKIP lint, mailpit_live, real_model (declared in project.yml)"
if [ $BASELINE = 1 ]; then
  mkdir -p .fixloop/baseline
  cp "$OUT"/*.log .fixloop/baseline/ 2>/dev/null
  date -u +%FT%TZ > .fixloop/baseline/taken_at
fi
rm -rf "$OUT"
exit $fail
