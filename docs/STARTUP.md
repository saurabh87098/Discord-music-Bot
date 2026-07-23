# 🔥 Phoenix — Startup Guide

> Enterprise-grade Discord music bot foundation built with Node.js, TypeScript, Discord.js v14, PostgreSQL, Redis, and Docker.

---

## Prerequisites

| Tool           | Minimum Version | Check                    |
| -------------- | --------------- | ------------------------ |
| Node.js        | 20.x LTS        | `node -v`                |
| npm            | 10.x            | `npm -v`                 |
| Docker         | 24.x            | `docker -v`              |
| Docker Compose | 2.x             | `docker compose version` |
| Git            | any             | `git --version`          |

---

## 1. Clone & Install

```bash
# Navigate to the project (already done in your workspace)
cd "Music bot"

# Install all dependencies
npm install
```

---

## 2. Configure Environment

```bash
# Copy the example file
cp .env.example .env
```

Open `.env` and fill in **all required values**:

| Variable            | Required | Description                                                                            |
| ------------------- | -------- | -------------------------------------------------------------------------------------- |
| `DISCORD_TOKEN`     | ✅       | Bot token from [Discord Developer Portal](https://discord.com/developers/applications) |
| `DISCORD_CLIENT_ID` | ✅       | Your application's client ID                                                           |
| `DISCORD_GUILD_ID`  | Dev only | Guild ID for instant dev command registration                                          |
| `DATABASE_URL`      | ✅       | Full PostgreSQL connection string                                                      |
| `POSTGRES_*`        | ✅       | Individual DB credentials (used by Docker)                                             |
| `REDIS_HOST`        | ✅       | Redis host (use `localhost` for local dev)                                             |
| `LOG_LEVEL`         | Optional | `debug` for dev, `info` for prod                                                       |

> **Security**: Never commit `.env` to version control. It is in `.gitignore`.

---

## 3. Getting a Discord Bot Token

1. Go to [discord.com/developers/applications](https://discord.com/developers/applications)
2. Click **"New Application"** → name it **Phoenix**
3. Go to **Bot** tab → click **"Add Bot"**
4. Under **Token**, click **"Reset Token"** → copy it to `DISCORD_TOKEN`
5. Copy the **Application ID** to `DISCORD_CLIENT_ID`
6. Under **Bot**, enable these **Privileged Gateway Intents**:
   - ✅ Server Members Intent
   - ✅ Message Content Intent
7. Go to **OAuth2 → URL Generator**:
   - Scopes: `bot`, `applications.commands`
   - Bot Permissions: `Connect`, `Speak`, `Send Messages`, `Embed Links`, `Read Message History`
8. Use the generated URL to invite the bot to your server

---

## 4. Option A: Docker Workflow (Recommended for Production)

```bash
# Build and start all services (postgres, redis, phoenix)
docker compose up --build

# Or run in the background
docker compose up --build -d

# Follow bot logs
docker compose logs -f phoenix

# Stop everything
docker compose down

# Stop and remove volumes (clean slate)
docker compose down -v
```

> The entrypoint automatically runs `prisma migrate deploy` before starting the bot.

---

## 5. Option B: Local Development Workflow

### Start Infrastructure Only

```bash
# Start only PostgreSQL and Redis in Docker
docker compose up postgres redis -d
```

### Run Prisma Migrations

```bash
# Run migrations against your local DB
npm run db:migrate

# Or for the first time, push the schema directly
npx prisma db push
```

### Generate Prisma Client

```bash
npm run db:generate
```

### Start the Bot in Watch Mode

```bash
npm run dev
```

The bot will restart automatically on file changes via `tsx watch`.

---

## 6. Deploy Slash Commands

Slash commands must be registered with Discord's API before they appear in the UI.

**Development** (instant, guild-scoped):

```bash
# Set DISCORD_GUILD_ID in your .env first
npm run commands:deploy
```

**Production** (global, up to 1 hour propagation):

```bash
# Remove or leave empty DISCORD_GUILD_ID in .env
npm run commands:deploy
```

---

## 7. Prisma Database Commands

```bash
# Generate the Prisma client after schema changes
npm run db:generate

# Create a new migration (development)
npm run db:migrate

# Apply migrations (production/CI)
npm run db:migrate:deploy

# Seed development data
npm run db:seed

# Open Prisma Studio (visual DB browser)
npm run db:studio

# Reset the database (development only — DESTRUCTIVE)
npm run db:reset
```

---

## 8. Build for Production

```bash
# Compile TypeScript to dist/
npm run build

# Start the compiled bot
npm start
```

---

## 9. Code Quality

```bash
# Lint (ESLint)
npm run lint
npm run lint:fix

# Format (Prettier)
npm run format
npm run format:check

# Type-check only (no emit)
npm run typecheck
```

Git hooks (via Husky) automatically run ESLint + Prettier on staged files before every commit.

---

## 10. Project Structure

```
phoenix/
├── src/
│   ├── commands/          # Slash commands (drop a file → live on restart)
│   │   └── utility/       # /ping, /help, /stats
│   ├── events/            # Discord.js event handlers
│   │   ├── client/        # ready, error, warn
│   │   ├── guild/         # guildCreate, guildDelete
│   │   └── interaction/   # interactionCreate
│   ├── services/          # Business logic layer
│   ├── repositories/      # Data-access layer
│   ├── domain/            # Pure entities, errors, interfaces
│   ├── infrastructure/    # Database, Redis, Logger
│   ├── handlers/          # Command/Event dynamic loaders
│   ├── container/         # DI container + token registry
│   ├── config/            # Zod-validated env config
│   ├── middleware/        # Error handler
│   ├── types/             # TypeScript interfaces
│   ├── utils/             # Embed builders, formatters
│   └── index.ts           # Bootstrap entry point
├── prisma/
│   ├── schema.prisma      # DB schema
│   └── seed.ts            # Dev seed
├── scripts/
│   └── deploy-commands.ts # Slash command registration
├── docker/
│   └── entrypoint.sh      # Container startup script
├── Dockerfile
├── docker-compose.yml
└── .env.example
```

---

## 11. Adding a New Command

1. Create a file in `src/commands/<category>/<name>.ts`
2. Export a `command` const satisfying the `SlashCommand` interface
3. Restart the bot (or `npm run dev` auto-reloads)
4. Run `npm run commands:deploy` to register with Discord

**Example:**

```ts
import { SlashCommandBuilder } from 'discord.js';
import type { SlashCommand } from '@types/Command.js';

export const command: SlashCommand = {
  data: new SlashCommandBuilder().setName('example').setDescription('An example command'),
  async execute(interaction) {
    await interaction.reply('Hello from Phoenix!');
  },
};
```

---

## 12. Adding a New Event

1. Create a file in `src/events/<category>/<name>.ts`
2. Export an `event` const satisfying the `BotEvent` interface
3. Restart the bot

**Example:**

```ts
import type { BotEvent } from '@types/Event.js';

export const event: BotEvent<'messageCreate'> = {
  name: 'messageCreate',
  async execute(message) {
    if (message.content === '!hello') {
      await message.reply('Hello!');
    }
  },
};
```

---

## 13. Environment Reference

See [`.env.example`](../.env.example) for the full list of environment variables with descriptions.

---

## 14. Troubleshooting

| Issue                             | Fix                                       |
| --------------------------------- | ----------------------------------------- |
| `DISCORD_TOKEN is required`       | Fill in `.env` from `.env.example`        |
| `Can't reach database`            | Run `docker compose up postgres -d`       |
| `Redis ECONNREFUSED`              | Run `docker compose up redis -d`          |
| Commands not appearing in Discord | Run `npm run commands:deploy`             |
| TypeScript errors on build        | Run `npm run typecheck` to see all errors |
| Prisma client not found           | Run `npm run db:generate`                 |

---

_Phoenix — Built for scale. Designed for music._ 🔥
