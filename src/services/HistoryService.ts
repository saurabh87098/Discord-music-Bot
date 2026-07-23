import type { IService } from '@domain/interfaces/IService.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import type { PrismaClient } from '@prisma/client';

/**
 * HistoryService — manages persistent search and playback history for users.
 * Supports capping history at 100 items, pinning entries, and stats calculation.
 */
export class HistoryService implements IService {
  private readonly logger = LoggerFactory.getLogger('HistoryService');

  constructor(private readonly prisma: PrismaClient) {}

  async initialize(): Promise<void> {
    this.logger.info('HistoryService initialized');
  }

  /** Add search query to user history (caps at 100) */
  async addSearch(userId: string, query: string): Promise<void> {
    try {
      const count = await this.prisma.searchHistory.count({
        where: { userId, type: 'search' },
      });

      if (count >= 100) {
        const oldest = await this.prisma.searchHistory.findFirst({
          where: { userId, type: 'search', isPinned: false },
          orderBy: { createdAt: 'asc' },
        });
        if (oldest) {
          await this.prisma.searchHistory.delete({ where: { id: oldest.id } });
        }
      }

      const existing = await this.prisma.searchHistory.findFirst({
        where: { userId, query, type: 'search' },
      });

      if (existing) {
        await this.prisma.searchHistory.update({
          where: { id: existing.id },
          data: { createdAt: new Date() },
        });
      } else {
        await this.prisma.searchHistory.create({
          data: { userId, query, type: 'search' },
        });
      }
    } catch (err) {
      this.logger.error({ err, userId, query }, 'Failed to save search history');
    }
  }

  /** Add a played song to history (caps at 100) */
  async addPlayedTrack(userId: string, trackTitle: string, author: string): Promise<void> {
    try {
      const query = `${trackTitle} - ${author}`;
      const count = await this.prisma.searchHistory.count({
        where: { userId, type: 'played' },
      });

      if (count >= 100) {
        const oldest = await this.prisma.searchHistory.findFirst({
          where: { userId, type: 'played', isPinned: false },
          orderBy: { createdAt: 'asc' },
        });
        if (oldest) {
          await this.prisma.searchHistory.delete({ where: { id: oldest.id } });
        }
      }

      const existing = await this.prisma.searchHistory.findFirst({
        where: { userId, query, type: 'played' },
      });

      if (existing) {
        await this.prisma.searchHistory.update({
          where: { id: existing.id },
          data: { createdAt: new Date() },
        });
      } else {
        await this.prisma.searchHistory.create({
          data: { userId, query, type: 'played' },
        });
      }
    } catch (err) {
      this.logger.error({ err, userId, trackTitle }, 'Failed to save play history');
    }
  }

  /** Toggle pin status for a history entry */
  async togglePin(userId: string, id: string): Promise<boolean> {
    const item = await this.prisma.searchHistory.findFirst({
      where: { id, userId },
    });
    if (!item) return false;

    await this.prisma.searchHistory.update({
      where: { id: item.id },
      data: { isPinned: !item.isPinned },
    });
    return !item.isPinned;
  }

  /** Retrieve history for a user (pinned items first, then newest) */
  async getHistory(userId: string, type: 'search' | 'played'): Promise<any[]> {
    return this.prisma.searchHistory.findMany({
      where: { userId, type },
      orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
      take: 50,
    });
  }

  /** Clear unpinned entries in user's history */
  async clearHistory(userId: string, type?: 'search' | 'played'): Promise<void> {
    await this.prisma.searchHistory.deleteMany({
      where: {
        userId,
        isPinned: false,
        ...(type ? { type } : {}),
      },
    });
  }

  /** Get favorite artists statistics */
  async getFavoriteStats(userId: string): Promise<{ artists: string[] }> {
    const plays = await this.prisma.searchHistory.findMany({
      where: { userId, type: 'played' },
      select: { query: true },
    });

    const artistCounts: Record<string, number> = {};

    for (const play of plays) {
      const parts = play.query.split(' - ');
      const artist = parts[1]?.trim();
      if (artist) {
        artistCounts[artist] = (artistCounts[artist] || 0) + 1;
      }
    }

    const sortedArtists = Object.entries(artistCounts)
      .sort((a, b) => b[1] - a[1])
      .map(([artist]) => artist)
      .slice(0, 5);

    return {
      artists: sortedArtists,
    };
  }
}
