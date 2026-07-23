import { env, isDevelopment } from '@config/env.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import { PrismaClient as _PrismaClient, type Prisma } from '@prisma/client';

// ── Singleton ─────────────────────────────────────────────────────────────────

const logger = LoggerFactory.getLogger('PrismaClient');

let _instance: _PrismaClient | null = null;

/**
 * Returns the singleton PrismaClient instance.
 * Creates it on first call with appropriate logging configuration.
 */
export function getPrismaClient(): _PrismaClient {
  if (_instance) return _instance;

  const logConfig: Prisma.LogDefinition[] = isDevelopment
    ? [
        { level: 'query', emit: 'event' },
        { level: 'info', emit: 'event' },
        { level: 'warn', emit: 'event' },
        { level: 'error', emit: 'event' },
      ]
    : [
        { level: 'warn', emit: 'event' },
        { level: 'error', emit: 'event' },
      ];

  _instance = new _PrismaClient({
    log: logConfig,
    datasources: {
      db: { url: env.DATABASE_URL },
    },
  });

  // Wire Prisma log events to Pino via a type-safe cast
  const prismaAny = _instance as _PrismaClient & {
    $on(event: string, cb: (e: Record<string, unknown>) => void): void;
  };

  if (isDevelopment) {
    prismaAny.$on('query', (e) => {
      logger.debug({ query: e.query, params: e.params, duration: e.duration }, 'Prisma query');
    });

    prismaAny.$on('info', (e) => {
      logger.info({ message: e.message }, 'Prisma info');
    });
  }

  prismaAny.$on('warn', (e) => {
    logger.warn({ message: e.message }, 'Prisma warning');
  });

  prismaAny.$on('error', (e) => {
    logger.error({ message: e.message }, 'Prisma error');
  });

  return _instance;
}

/**
 * Gracefully disconnect the Prisma client.
 */
export async function disconnectPrisma(): Promise<void> {
  if (_instance) {
    await _instance.$disconnect();
    _instance = null;
    logger.info('Prisma client disconnected');
  }
}

/** Re-export the type for use in repositories */
export type { _PrismaClient as PrismaClient };
