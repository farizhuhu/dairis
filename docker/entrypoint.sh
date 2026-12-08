#!/usr/bin/env bash
# Container start: seed the demo database on first run, then run the API and the simulator.
# If either process stops, the container stops, so Dokploy restarts it.
set -euo pipefail
cd /app

if [ ! -f "$DATABASE_PATH" ] || [ "${RESET_DB_ON_START:-false}" = "true" ]; then
  echo "Seeding demo database at $DATABASE_PATH"
  pnpm --filter @dairis/db reset
fi

pnpm --filter @dairis/api start &
pnpm --filter @dairis/simulator start &

trap 'kill 0' SIGTERM SIGINT
wait -n
echo "A demo process stopped; stopping the container."
kill 0
