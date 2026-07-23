import type { UserEntity, UserPreferences } from '@domain/entities/User.js';
import { DEFAULT_USER_PREFERENCES } from '@domain/entities/User.js';
import { NotFoundError, PermissionError } from '@domain/errors/AppError.js';
import type { IService } from '@domain/interfaces/IService.js';
import { CacheService } from '@infrastructure/cache/RedisClient.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import type { UserRepository } from '@repositories/UserRepository.js';

const CACHE_TTL = 600; // 10 minutes
const CACHE_KEY = (discordId: string) => `user:${discordId}`;

/**
 * UserService — application layer for user business logic.
 */
export class UserService implements IService {
  private readonly logger = LoggerFactory.getLogger('UserService');
  private readonly cache = new CacheService('user');

  constructor(private readonly userRepository: UserRepository) {}

  async initialize(): Promise<void> {
    this.logger.info('UserService initialized');
  }

  /**
   * Upsert a user on first interaction.
   */
  async upsertUser(data: {
    discordId: string;
    username: string;
    displayName?: string | null;
    avatarUrl?: string | null;
  }): Promise<UserEntity> {
    const user = await this.userRepository.upsert(data);
    await this.cache.del(CACHE_KEY(user.discordId));
    return user;
  }

  /**
   * Get a user by Discord ID (cached).
   * Throws NotFoundError if user not found.
   */
  async getUser(discordId: string): Promise<UserEntity> {
    return this.cache.remember(CACHE_KEY(discordId), CACHE_TTL, async () => {
      const user = await this.userRepository.findByDiscordId(discordId);
      if (!user) throw new NotFoundError('User', discordId);
      return user;
    });
  }

  /**
   * Get user preferences, falling back to defaults.
   */
  async getUserPreferences(discordId: string): Promise<Required<UserPreferences>> {
    const user = await this.getUser(discordId);
    return { ...DEFAULT_USER_PREFERENCES, ...user.preferences };
  }

  /**
   * Check whether a user is blacklisted.
   * Throws PermissionError if they are.
   */
  async assertNotBlacklisted(discordId: string): Promise<void> {
    const user = await this.userRepository.findByDiscordId(discordId);
    if (user?.isBlacklisted) {
      const reason = user.blacklistReason ?? 'No reason provided.';
      throw new PermissionError(`You are blacklisted from using Phoenix. Reason: ${reason}`);
    }
  }

  /**
   * Blacklist a user.
   */
  async blacklistUser(discordId: string, reason: string): Promise<UserEntity> {
    const user = await this.userRepository.blacklist(discordId, reason);
    await this.cache.del(CACHE_KEY(discordId));
    this.logger.warn({ discordId, reason }, 'User blacklisted');
    return user;
  }

  /**
   * Remove a user from the blacklist.
   */
  async unblacklistUser(discordId: string): Promise<UserEntity> {
    const user = await this.userRepository.unblacklist(discordId);
    await this.cache.del(CACHE_KEY(discordId));
    this.logger.info({ discordId }, 'User unblacklisted');
    return user;
  }

  /**
   * Get total user count (used for stats command).
   */
  async getTotalUserCount(): Promise<number> {
    return this.userRepository.countAll();
  }
}
