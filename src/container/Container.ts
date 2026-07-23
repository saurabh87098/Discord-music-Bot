import { LoggerFactory, type Logger } from '@infrastructure/logger/Logger.js';

// ── Token Registry ────────────────────────────────────────────────────────────

/**
 * DI token registry. All injectable services must have a unique symbol token.
 * Using symbols prevents token collisions across modules.
 */
export const TOKENS = {
  // Infrastructure
  PrismaClient: Symbol('PrismaClient'),
  RedisClient: Symbol('RedisClient'),
  CacheService: Symbol('CacheService'),
  DiscordClient: Symbol('DiscordClient'),
  Logger: Symbol('Logger'),

  // Repositories
  GuildRepository: Symbol('GuildRepository'),
  UserRepository: Symbol('UserRepository'),

  // Services
  GuildService: Symbol('GuildService'),
  UserService: Symbol('UserService'),

  // Music
  LavaManager: Symbol('LavaManager'),
  MusicService: Symbol('MusicService'),
  SearchService: Symbol('SearchService'),
  QueueService: Symbol('QueueService'),
  PlaylistService: Symbol('PlaylistService'),
  HistoryService: Symbol('HistoryService'),
  LyricsService: Symbol('LyricsService'),
  RecommendationService: Symbol('RecommendationService'),
  StatsService: Symbol('StatsService'),
  PlayerEventHandler: Symbol('PlayerEventHandler'),
} as const;

export type Token = (typeof TOKENS)[keyof typeof TOKENS];

// ── Container ─────────────────────────────────────────────────────────────────

type Factory<T> = (container: Container) => T;

/**
 * Lightweight synchronous DI container.
 *
 * Design principles:
 * - No decorators or reflect-metadata (keeps TypeScript config simple)
 * - Lazy instantiation — factories are called on first resolve
 * - Singleton scope by default — one instance per token per container
 * - Circular dependency detection via a resolution stack
 *
 * @example
 * const container = new Container();
 * container.register(TOKENS.Logger, () => LoggerFactory.getLogger('App'));
 * container.register(TOKENS.GuildService, (c) =>
 *   new GuildService(c.resolve(TOKENS.GuildRepository))
 * );
 * const guildService = container.resolve<GuildService>(TOKENS.GuildService);
 */
export class Container {
  private readonly factories = new Map<symbol, Factory<unknown>>();
  private readonly instances = new Map<symbol, unknown>();
  private readonly resolutionStack: symbol[] = [];
  private readonly logger: Logger;

  constructor() {
    this.logger = LoggerFactory.getLogger('Container');
  }

  /**
   * Register a factory function for a token.
   * The factory is called lazily on first resolve.
   *
   * @param token   - The DI token (from TOKENS)
   * @param factory - Factory function receiving the container for nested resolution
   */
  register<T>(token: symbol, factory: Factory<T>): this {
    if (this.factories.has(token)) {
      this.logger.warn({ token: token.toString() }, 'Token already registered — overwriting');
    }
    this.factories.set(token, factory);
    return this;
  }

  /**
   * Register a pre-constructed instance directly.
   */
  registerInstance<T>(token: symbol, instance: T): this {
    this.instances.set(token, instance);
    return this;
  }

  /**
   * Resolve a registered token to its singleton instance.
   * Creates the instance on first call; returns cached instance thereafter.
   *
   * @throws Error if the token is not registered or if a circular dependency is detected
   */
  resolve<T>(token: symbol): T {
    // Return cached instance
    if (this.instances.has(token)) {
      return this.instances.get(token) as T;
    }

    // Circular dependency guard
    if (this.resolutionStack.includes(token)) {
      const cycle = [...this.resolutionStack, token].map((t) => t.toString()).join(' → ');
      throw new Error(`Circular dependency detected: ${cycle}`);
    }

    const factory = this.factories.get(token);
    if (!factory) {
      throw new Error(`No factory registered for token: ${token.toString()}`);
    }

    this.resolutionStack.push(token);
    try {
      const instance = factory(this);
      this.instances.set(token, instance);
      this.logger.debug({ token: token.toString() }, 'Resolved DI token');
      return instance as T;
    } finally {
      this.resolutionStack.pop();
    }
  }

  /**
   * Check if a token has been registered.
   */
  has(token: symbol): boolean {
    return this.factories.has(token) || this.instances.has(token);
  }

  /**
   * Reset the container (primarily for testing).
   */
  reset(): void {
    this.factories.clear();
    this.instances.clear();
  }
}
