#!/usr/bin/env bash
# Container start: Mailpit (when SMTP_HOST is this container), the demo database on first run,
# then the API and the simulator. If any process stops, the container stops so Dokploy restarts it.
set -euo pipefail
cd /app
mkdir -p "$(dirname "$DATABASE_PATH")"

case "${SMTP_HOST:-}" in
  127.0.0.1|localhost)
    mailpit --smtp 127.0.0.1:1025 --listen 127.0.0.1:8025 --database "$(dirname "$DATABASE_PATH")/mailpit.db" --max 5000 --quiet &
    ;;
esac

if [ ! -f "$DATABASE_PATH" ] || [ "${RESET_DB_ON_START:-false}" = "true" ]; then
  # Seed into a temporary file and move it into place, so a restart mid-seed never leaves a half-built database.
  echo "Seeding demo database at $DATABASE_PATH (a few minutes on first start)"
  tmp="$DATABASE_PATH.seeding"
  rm -f "$tmp" "$tmp-wal" "$tmp-shm"
  DATABASE_PATH="$tmp" pnpm --filter @dairis/db reset
  rm -f "$DATABASE_PATH-wal" "$DATABASE_PATH-shm"
  mv "$tmp" "$DATABASE_PATH"
fi

pnpm --filter @dairis/api start &
pnpm --filter @dairis/simulator start &

trap 'kill 0' SIGTERM SIGINT
wait -n
echo "A demo process stopped; stopping the container."
kill 0
