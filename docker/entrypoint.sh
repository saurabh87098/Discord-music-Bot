#!/bin/sh
# ============================================================
#  Phoenix — Container Entrypoint
#
#  Uses `prisma db push` instead of `prisma migrate deploy`
#  because this project manages the schema via db push
#  (no migration files in prisma/migrations/).
#
#  `db push` is idempotent: it applies the schema to the
#  database without requiring migration history files.
# ============================================================

set -e

echo "🔥 Phoenix — Starting up"
echo "NODE_ENV: $NODE_ENV"
echo ""

echo "📦 Syncing Prisma schema..."
npx prisma db push --skip-generate --accept-data-loss
echo "✅ Schema sync complete"

echo ""
echo "🚀 Starting Phoenix bot..."
exec node dist/index.js
