import { env, isDevelopment } from '@config/env.js';
import pino, { type Logger as PinoLogger } from 'pino';

// ── Root logger ───────────────────────────────────────────────────────────────

const transport = isDevelopment
  ? pino.transport({
      target: 'pino-pretty',
      options: {
        colorize: true,
        translateTime: 'SYS:HH:MM:ss.l',
        ignore: 'pid,hostname',
        singleLine: false,
        messageFormat: '[{module}] {msg}',
      },
    })
  : undefined;

/**
 * Root Pino logger instance.
 * Use `LoggerFactory.getLogger(name)` for scoped child loggers.
 */
export const rootLogger: PinoLogger = pino(
  {
    level: env.LOG_LEVEL,
    base: {
      pid: process.pid,
      env: env.NODE_ENV,
    },
    timestamp: pino.stdTimeFunctions.isoTime,
    serializers: {
      err: pino.stdSerializers.err,
      error: pino.stdSerializers.err,
    },
    redact: {
      paths: ['DISCORD_TOKEN', 'DATABASE_URL', 'REDIS_PASSWORD', 'POSTGRES_PASSWORD'],
      censor: '[REDACTED]',
    },
  },
  transport,
);

// ── Logger Factory ────────────────────────────────────────────────────────────

/**
 * Factory for creating module-scoped child loggers.
 *
 * @example
 * const logger = LoggerFactory.getLogger('CommandHandler');
 * logger.info('Handler initialized');
 */
export class LoggerFactory {
  private static readonly instances = new Map<string, PinoLogger>();

  /**
   * Get or create a child logger scoped to the given module name.
   * Child loggers inherit the root level and transport but include
   * a `module` field in every log line for easy filtering.
   */
  static getLogger(module: string): PinoLogger {
    const existing = this.instances.get(module);
    if (existing) return existing;

    const child = rootLogger.child({ module });
    this.instances.set(module, child);
    return child;
  }

  /** Update the log level for all loggers at runtime */
  static setLevel(level: pino.LevelWithSilent): void {
    rootLogger.level = level;
  }
}

export type { PinoLogger as Logger };
