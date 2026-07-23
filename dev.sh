#!/bin/bash
# ============================================================
#  Phoenix — One-Click Development Start Script
# ============================================================
set -e

echo "🔥 Starting Phoenix Music Bot Development Environment..."

# 1. Verify Docker is running
if ! docker info >/dev/null 2>&1; then
    echo "❌ Error: Docker is not running. Please start Docker Desktop first."
    exit 1
fi

# 2. Spin up Postgres, Redis & Lavalink containers
echo "🐳 Starting PostgreSQL, Redis, and Lavalink containers..."
docker compose up postgres redis lavalink -d

# 3. Wait for Lavalink to be fully ready (JVM takes ~10 seconds to boot)
echo "⏳ Waiting for Lavalink audio server to be ready..."
LAVALINK_READY=false
for i in $(seq 1 30); do
    STATUS=$(curl -s -o /dev/null -w "%{http_code}" \
        http://localhost:2333/v4/info \
        -H "Authorization: youshallnotpass" 2>/dev/null || echo "000")
    if [ "$STATUS" = "200" ]; then
        echo "✅ Lavalink is ready!"
        LAVALINK_READY=true
        break
    fi
    echo "   Attempt $i/30 — Lavalink not ready yet (HTTP $STATUS), retrying in 2s..."
    sleep 2
done

if [ "$LAVALINK_READY" = "false" ]; then
    echo "⚠️  Warning: Lavalink did not become ready in time. The bot will retry connecting automatically."
fi

# 4. Free port 3000 if already occupied
if lsof -i :3000 -t >/dev/null 2>&1; then
    echo "🔌 Freeing port 3000 (previous bot process found)..."
    lsof -i :3000 -t | xargs kill -9 2>/dev/null || true
    sleep 1
fi

# 5. Synchronize database tables
echo "📁 Syncing Prisma database schemas..."
npx prisma db push

# 6. Compile typescript assets
echo "⚙️ Building project ESM files..."
npm run build

# 7. Deploy slash commands
echo "🚀 Deploying slash commands to Discord gateway..."
npm run commands:deploy

# 8. Boot the bot sharding processes
echo "⭐ Bootstrapping sharded bot process launcher..."
npm run dev:sharded

