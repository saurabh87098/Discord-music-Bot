import type { GuildEntity, GuildSettings } from '@domain/entities/Guild.js';
import { DatabaseError } from '@domain/errors/AppError.js';
import type { Guild as PrismaGuild, PrismaClient } from '@prisma/client';

import { BaseRepository } from './base/BaseRepository.js';

/**
 * Guild repository — data access for Discord guild records.
 *
 * Follows the Repository pattern: the domain layer calls this via
 * the IRepository<GuildEntity> interface; Prisma internals are hidden here.
 */
export class GuildRepository extends BaseRepository<GuildEntity, PrismaGuild> {
  constructor(prisma: PrismaClient) {
    super(prisma);
  }

  protected get resourceName(): string {
    return 'Guild';
  }

  protected get delegate() {
    return this.prisma.guild;
  }

  protected toDomain(prismaGuild: PrismaGuild): GuildEntity {
    return {
      id: prismaGuild.id,
      discordId: prismaGuild.discordId,
      name: prismaGuild.name,
      iconUrl: prismaGuild.iconUrl,
      ownerId: prismaGuild.ownerId,
      locale: prismaGuild.locale,
      prefix: prismaGuild.prefix,
      isActive: prismaGuild.isActive,
      settings: prismaGuild.settings as GuildSettings,
      createdAt: prismaGuild.createdAt,
      updatedAt: prismaGuild.updatedAt,
    };
  }

  // ── Domain-specific queries ───────────────────────────────────────────────

  /**
   * Find a guild by its Discord snowflake ID.
   */
  async findByDiscordId(discordId: string): Promise<GuildEntity | null> {
    try {
      const guild = await this.prisma.guild.findUnique({ where: { discordId } });
      return guild ? this.toDomain(guild) : null;
    } catch (err) {
      throw new DatabaseError('Failed to find guild by Discord ID', err);
    }
  }

  /**
   * Upsert a guild record — creates if new, updates name/icon if existing.
   */
  async upsert(data: {
    discordId: string;
    name: string;
    ownerId: string;
    iconUrl?: string | null;
    locale?: string;
  }): Promise<GuildEntity> {
    try {
      const guild = await this.prisma.guild.upsert({
        where: { discordId: data.discordId },
        create: {
          discordId: data.discordId,
          name: data.name,
          ownerId: data.ownerId,
          iconUrl: data.iconUrl ?? null,
          locale: data.locale ?? 'en-US',
        },
        update: {
          name: data.name,
          ownerId: data.ownerId,
          iconUrl: data.iconUrl ?? null,
          isActive: true,
        },
      });
      return this.toDomain(guild);
    } catch (err) {
      throw new DatabaseError('Failed to upsert guild', err);
    }
  }

  /**
   * Mark a guild as inactive (bot left the server).
   */
  async deactivate(discordId: string): Promise<void> {
    try {
      await this.prisma.guild.update({
        where: { discordId },
        data: { isActive: false },
      });
    } catch (err) {
      throw new DatabaseError('Failed to deactivate guild', err);
    }
  }

  /**
   * Update guild settings (partial merge).
   */
  async updateSettings(discordId: string, settings: Partial<GuildSettings>): Promise<GuildEntity> {
    try {
      const current = await this.prisma.guild.findUnique({ where: { discordId } });
      const merged = { ...(current?.settings as GuildSettings | undefined), ...settings };

      const updated = await this.prisma.guild.update({
        where: { discordId },
        data: { settings: merged },
      });
      return this.toDomain(updated);
    } catch (err) {
      throw new DatabaseError('Failed to update guild settings', err);
    }
  }

  /**
   * Get total count of active guilds.
   */
  async countActive(): Promise<number> {
    try {
      return await this.prisma.guild.count({ where: { isActive: true } });
    } catch (err) {
      throw new DatabaseError('Failed to count active guilds', err);
    }
  }
}
