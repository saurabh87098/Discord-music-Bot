import type { GuildEntity, GuildSettings } from '@domain/entities/Guild.js';
import { DEFAULT_GUILD_SETTINGS } from '@domain/entities/Guild.js';
import { NotFoundError } from '@domain/errors/AppError.js';
import type { IService } from '@domain/interfaces/IService.js';
import { CacheService } from '@infrastructure/cache/RedisClient.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import type { GuildRepository } from '@repositories/GuildRepository.js';

const CACHE_TTL = 300; // 5 minutes
const CACHE_KEY = (discordId: string) => `guild:${discordId}`;

/**
 * GuildService — application layer for guild business logic.
 *
 * Responsibilities:
 * - Coordinate guild data access through the repository
 * - Apply default settings for new guilds
 * - Cache frequently-accessed guild records
 * - Expose clean, typed methods to commands and event handlers
 */
export class GuildService implements IService {
  private readonly logger = LoggerFactory.getLogger('GuildService');
  private readonly cache = new CacheService('guild');

  constructor(private readonly guildRepository: GuildRepository) {}

  // ── Lifecycle ─────────────────────────────────────────────────────────────

  async initialize(): Promise<void> {
    this.logger.info('GuildService initialized');
  }

  // ── Methods ───────────────────────────────────────────────────────────────

  /**
   * Upsert a guild record when the bot joins a server or the bot starts.
   * Applies default settings to newly created guilds.
   */
  async upsertGuild(data: {
    discordId: string;
    name: string;
    ownerId: string;
    iconUrl?: string | null;
    locale?: string;
  }): Promise<GuildEntity> {
    const guild = await this.guildRepository.upsert(data);

    // Apply defaults to newly created guilds (settings will be empty {})
    const hasSettings = Object.keys(guild.settings).length > 0;
    if (!hasSettings) {
      const withDefaults = await this.guildRepository.updateSettings(
        guild.discordId,
        DEFAULT_GUILD_SETTINGS,
      );
      await this.cache.del(CACHE_KEY(guild.discordId));
      return withDefaults;
    }

    await this.cache.del(CACHE_KEY(guild.discordId));
    return guild;
  }

  /**
   * Get a guild by Discord ID, using the cache for performance.
   * Throws NotFoundError if the guild has never been registered.
   */
  async getGuild(discordId: string): Promise<GuildEntity> {
    return this.cache.remember(CACHE_KEY(discordId), CACHE_TTL, async () => {
      const guild = await this.guildRepository.findByDiscordId(discordId);
      if (!guild) throw new NotFoundError('Guild', discordId);
      return guild;
    });
  }

  /**
   * Get guild settings, falling back to defaults for missing fields.
   */
  async getGuildSettings(discordId: string): Promise<Required<GuildSettings>> {
    const guild = await this.getGuild(discordId);
    return { ...DEFAULT_GUILD_SETTINGS, ...guild.settings };
  }

  /**
   * Update specific guild settings.
   */
  async updateGuildSettings(
    discordId: string,
    settings: Partial<GuildSettings>,
  ): Promise<GuildEntity> {
    const updated = await this.guildRepository.updateSettings(discordId, settings);
    await this.cache.del(CACHE_KEY(discordId));
    this.logger.info({ discordId, settings }, 'Guild settings updated');
    return updated;
  }

  /**
   * Mark a guild as inactive when the bot leaves.
   */
  async deactivateGuild(discordId: string): Promise<void> {
    await this.guildRepository.deactivate(discordId);
    await this.cache.del(CACHE_KEY(discordId));
    this.logger.info({ discordId }, 'Guild deactivated');
  }

  /**
   * Get the count of active guilds (used for stats command).
   */
  async getActiveGuildCount(): Promise<number> {
    return this.guildRepository.countActive();
  }
}
