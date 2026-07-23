# 💻 Local Startup Guide

Follow this guide to get the Phoenix Discord music bot running and tested on your local development machine.

---

## 1. Prerequisites

Ensure you have the following installed on your machine:

- **Node.js**: `v20.x` or higher (LTS recommended)
- **npm**: `v10.x` or higher
- **Docker & Docker Compose**: Used to spin up local database and cache services easily.

---

## 2. Environment Configuration

1. Clone the environment template:
   ```bash
   cp .env.example .env
   ```
2. Open `.env` and fill in your credentials:
   - `DISCORD_TOKEN`: Your Discord application bot token.
   - `DISCORD_CLIENT_ID`: Your Discord application ID.
   - `DATABASE_URL`: Set to `postgresql://phoenix:phoenix_password@localhost:5432/phoenix_db?schema=public` for local Docker database.
   - `REDIS_PASSWORD`: Set a secure password (e.g., `phoenix_redis_password`).
   - Comment out or delete `SHARD_COUNT` to use automatic shard calculations.

---

## 3. Run Backend Services (Postgres & Redis)

Start the local PostgreSQL database and Redis caching servers in the background using Docker Compose:

```bash
docker compose up postgres redis -d
```

Verify that the services are active:

```bash
docker ps
```

---

## 4. Database Setup & Sync

Build the database tables in your local Postgres container and generate the Prisma client:

```bash
# Push schema changes to Postgres
npx prisma db push

# Generate local Prisma Client bindings
npm run db:generate
```

---

## 5. Register Slash Commands

Slash commands must be deployed to Discord's API before they appear in your server:

- **Development** (instant update, guild-scoped):
  1. Add your development server ID to `DISCORD_GUILD_ID` in `.env`.
  2. Run command deployment:
     ```bash
     npm run commands:deploy
     ```
- **Production** (takes up to 1 hour, global-scoped):
  1. Ensure `DISCORD_GUILD_ID` is empty or commented out in `.env`.
  2. Run command deployment:
     ```bash
     npm run commands:deploy
     ```

---

## 6. Run the Test Suite

Execute the Jest unit test suites to verify that i18n, EQ presets, and backup systems are fully operational:

```bash
npm test
```

---

## 7. Start the Bot

- **Standard Mode (Single Shard)**:
  ```bash
  npm run dev
  ```
- **Sharded Mode (Process Clustering)**:
  ```bash
  npm run dev:sharded
  ```
- **Build & Run Production Output locally**:
  ```bash
  npm run build
  npm start
  ```
