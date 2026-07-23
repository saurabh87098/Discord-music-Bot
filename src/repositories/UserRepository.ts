import type { UserEntity, UserPreferences } from '@domain/entities/User.js';
import { DatabaseError } from '@domain/errors/AppError.js';
import type { User as PrismaUser, PrismaClient } from '@prisma/client';

import { BaseRepository } from './base/BaseRepository.js';

/**
 * User repository — data access for Discord user records.
 */
export class UserRepository extends BaseRepository<UserEntity, PrismaUser> {
  constructor(prisma: PrismaClient) {
    super(prisma);
  }

  protected get resourceName(): string {
    return 'User';
  }

  protected get delegate() {
    return this.prisma.user;
  }

  protected toDomain(prismaUser: PrismaUser): UserEntity {
    return {
      id: prismaUser.id,
      discordId: prismaUser.discordId,
      username: prismaUser.username,
      displayName: prismaUser.displayName,
      avatarUrl: prismaUser.avatarUrl,
      isBlacklisted: prismaUser.isBlacklisted,
      blacklistReason: prismaUser.blacklistReason,
      preferences: prismaUser.preferences as UserPreferences,
      createdAt: prismaUser.createdAt,
      updatedAt: prismaUser.updatedAt,
    };
  }

  // ── Domain-specific queries ───────────────────────────────────────────────

  /**
   * Find a user by their Discord snowflake ID.
   */
  async findByDiscordId(discordId: string): Promise<UserEntity | null> {
    try {
      const user = await this.prisma.user.findUnique({ where: { discordId } });
      return user ? this.toDomain(user) : null;
    } catch (err) {
      throw new DatabaseError('Failed to find user by Discord ID', err);
    }
  }

  /**
   * Upsert a user record — creates if new, updates username/avatar if existing.
   */
  async upsert(data: {
    discordId: string;
    username: string;
    displayName?: string | null;
    avatarUrl?: string | null;
  }): Promise<UserEntity> {
    try {
      const user = await this.prisma.user.upsert({
        where: { discordId: data.discordId },
        create: {
          discordId: data.discordId,
          username: data.username,
          displayName: data.displayName ?? null,
          avatarUrl: data.avatarUrl ?? null,
        },
        update: {
          username: data.username,
          displayName: data.displayName ?? null,
          avatarUrl: data.avatarUrl ?? null,
        },
      });
      return this.toDomain(user);
    } catch (err) {
      throw new DatabaseError('Failed to upsert user', err);
    }
  }

  /**
   * Blacklist a user.
   */
  async blacklist(discordId: string, reason: string): Promise<UserEntity> {
    try {
      const user = await this.prisma.user.update({
        where: { discordId },
        data: { isBlacklisted: true, blacklistReason: reason },
      });
      return this.toDomain(user);
    } catch (err) {
      throw new DatabaseError('Failed to blacklist user', err);
    }
  }

  /**
   * Remove a user from the blacklist.
   */
  async unblacklist(discordId: string): Promise<UserEntity> {
    try {
      const user = await this.prisma.user.update({
        where: { discordId },
        data: { isBlacklisted: false, blacklistReason: null },
      });
      return this.toDomain(user);
    } catch (err) {
      throw new DatabaseError('Failed to unblacklist user', err);
    }
  }

  /**
   * Update user preferences (partial merge).
   */
  async updatePreferences(
    discordId: string,
    preferences: Partial<UserPreferences>,
  ): Promise<UserEntity> {
    try {
      const current = await this.prisma.user.findUnique({ where: { discordId } });
      const merged = { ...(current?.preferences as UserPreferences | undefined), ...preferences };

      const updated = await this.prisma.user.update({
        where: { discordId },
        data: { preferences: merged },
      });
      return this.toDomain(updated);
    } catch (err) {
      throw new DatabaseError('Failed to update user preferences', err);
    }
  }

  /**
   * Get total count of all users.
   */
  async countAll(): Promise<number> {
    try {
      return await this.prisma.user.count();
    } catch (err) {
      throw new DatabaseError('Failed to count users', err);
    }
  }
}
