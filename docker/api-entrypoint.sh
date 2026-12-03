#!/bin/sh
set -e
cd /app/server
echo "Applying database migrations…"
npx prisma migrate deploy
echo "Seeding (idempotent)…"
node dist/seed/index.js
echo "Starting RAMP API…"
exec node dist/index.js
