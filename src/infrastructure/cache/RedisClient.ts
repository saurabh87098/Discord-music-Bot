import { env } from '@config/env.js';
import { CacheError } from '@domain/errors/AppError.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import { Redis, type RedisOptions } from 'ioredis';

// ── Singleton ─────────────────────────────────────────────────────────────────

const logger = LoggerFactory.getLogger('RedisClient');

let _instance: Redis | null = null;

function createRedisClient(): Redis {
  const baseOptions: RedisOptions = {
    lazyConnect: true,
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
  };

  const client = env.REDIS_URL
    ? new Redis(env.REDIS_URL, baseOptions)
    : new Redis({
        ...baseOptions,
        host: env.REDIS_HOST,
        port: env.REDIS_PORT,
        password: env.REDIS_PASSWORD ?? undefined,
        db: env.REDIS_DB,
      });

  client.on('connect', () => logger.info('Redis client connected'));
  client.on('ready', () => logger.info('Redis client ready'));
  client.on('error', (err: Error) => logger.error({ err }, 'Redis client error'));
  client.on('close', () => logger.warn('Redis connection closed'));
  client.on('reconnecting', () => logger.info('Redis client reconnecting...'));

  return client;
}

/**
 * Returns the singleton Redis client instance.
 */
export function getRedisClient(): Redis {
  if (_instance) return _instance;
  _instance = createRedisClient();
  return _instance;
}

/**
 * Gracefully disconnect the Redis client.
 */
export async function disconnectRedis(): Promise<void> {
  if (_instance) {
    await _instance.quit();
    _instance = null;
    logger.info('Redis client disconnected');
  }
}

// ── Typed Cache Helpers ───────────────────────────────────────────────────────

/**
 * Typed Redis cache helpers for common operations.
 */
export class CacheService {
  private readonly redis: Redis;
  private readonly prefix: string;

  constructor(prefix = 'phoenix') {
    this.redis = getRedisClient();
    this.prefix = prefix;
  }

  private key(k: string): string {
    return `${this.prefix}:${k}`;
  }

  async get<T>(key: string): Promise<T | null> {
    try {
      const value = await this.redis.get(this.key(key));
      return value ? (JSON.parse(value) as T) : null;
    } catch (err) {
      throw new CacheError(`Failed to get cache key '${key}'`, err);
    }
  }

  async set<T>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    try {
      const serialized = JSON.stringify(value);
      if (ttlSeconds !== undefined) {
        await this.redis.setex(this.key(key), ttlSeconds, serialized);
      } else {
        await this.redis.set(this.key(key), serialized);
      }
    } catch (err) {
      throw new CacheError(`Failed to set cache key '${key}'`, err);
    }
  }

  async del(key: string): Promise<void> {
    try {
      await this.redis.del(this.key(key));
    } catch (err) {
      throw new CacheError(`Failed to delete cache key '${key}'`, err);
    }
  }

  async delPattern(pattern: string): Promise<void> {
    try {
      const keys = await this.redis.keys(this.key(pattern));
      if (keys.length > 0) {
        await this.redis.del(...keys);
      }
    } catch (err) {
      throw new CacheError(`Failed to delete cache pattern '${pattern}'`, err);
    }
  }

  async exists(key: string): Promise<boolean> {
    try {
      return (await this.redis.exists(this.key(key))) === 1;
    } catch (err) {
      throw new CacheError(`Failed to check existence of key '${key}'`, err);
    }
  }

  async expire(key: string, ttlSeconds: number): Promise<void> {
    try {
      await this.redis.expire(this.key(key), ttlSeconds);
    } catch (err) {
      throw new CacheError(`Failed to set expire on key '${key}'`, err);
    }
  }

  async remember<T>(key: string, ttlSeconds: number, compute: () => Promise<T>): Promise<T> {
    const cached = await this.get<T>(key);
    if (cached !== null) return cached;
    const value = await compute();
    await this.set(key, value, ttlSeconds);
    return value;
  }
}

/** Re-export Redis type for injection */
export type { Redis };
