// Load .env here so it is read before validation, even when the bundler
// orders this module ahead of the entry point's own dotenv import.
import 'dotenv/config';
import { z } from 'zod';

// ── Environment schema ────────────────────────────────────────────────────────

const envSchema = z.object({
  // Node environment
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),

  // Discord
  DISCORD_TOKEN: z.string().min(1, 'DISCORD_TOKEN is required'),
  DISCORD_CLIENT_ID: z.string().min(1, 'DISCORD_CLIENT_ID is required'),
  DISCORD_GUILD_ID: z.string().optional(),

  // PostgreSQL
  DATABASE_URL: z.string().url('DATABASE_URL must be a valid PostgreSQL connection string'),
  POSTGRES_HOST: z.string().default('localhost'),
  POSTGRES_PORT: z.coerce.number().int().positive().default(5432),
  POSTGRES_USER: z.string().default('phoenix'),
  POSTGRES_PASSWORD: z.string().default('phoenix_password'),
  POSTGRES_DB: z.string().default('phoenix_db'),

  // Redis
  REDIS_HOST: z.string().default('localhost'),
  REDIS_PORT: z.coerce.number().int().positive().default(6379),
  REDIS_PASSWORD: z.string().optional(),
  REDIS_DB: z.coerce.number().int().min(0).max(15).default(0),
  REDIS_URL: z.string().optional(),

  // Application
  BOT_STATUS: z.string().default('Phoenix Music 🎵'),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
  SHARD_COUNT: z.coerce.number().int().positive().optional(),

  // Lavalink
  LAVALINK_HOST: z.string().default('localhost'),
  LAVALINK_PORT: z.coerce.number().int().positive().default(2333),
  LAVALINK_PASSWORD: z.string().default('youshallnotpass'),
  LAVALINK_SECURE: z
    .string()
    .transform((v) => v === 'true')
    .pipe(z.boolean())
    .default('false'),
  LAVALINK_IDENTIFIER: z.string().default('phoenix-main'),

  // Bot Owners (comma-separated list of IDs)
  OWNER_IDS: z.string().default(''),

  // Spotify Web API Integration (Optional)
  SPOTIFY_CLIENT_ID: z.string().optional(),
  SPOTIFY_CLIENT_SECRET: z.string().optional(),

  // Port config
  PORT: z.string().optional(),
});

// ── Validation ────────────────────────────────────────────────────────────────

function validateEnv() {
  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    const errors = result.error.errors
      .map((e) => `  • ${e.path.join('.')}: ${e.message}`)
      .join('\n');

    console.error('❌ Invalid environment configuration:\n' + errors);
    console.error('\nPlease check your .env file against .env.example');
    process.exit(1);
  }

  return result.data;
}

// ── Singleton export ──────────────────────────────────────────────────────────

/**
 * Validated, typed environment configuration.
 * Accessing this object will throw a process.exit(1) if any required
 * variable is missing or malformed — guaranteeing fail-fast behaviour.
 */
export const env = validateEnv();

/** Shorthand helpers */
export const isDevelopment = env.NODE_ENV === 'development';
export const isProduction = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';

/** Parsed owner IDs list */
export const ownerIds = env.OWNER_IDS.split(',')
  .map((id) => id.trim())
  .filter(Boolean);

/** The type of the validated env object */
export type Env = typeof env;
