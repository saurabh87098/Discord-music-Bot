import type { IService } from '@domain/interfaces/IService.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import type { PrismaClient } from '@prisma/client';

/**
 * StatsService — logs play history and provides timeframe-specific
 * leaderboard metrics (daily, weekly, monthly, and all-time).
 */
export class StatsService implements IService {
  private readonly logger = LoggerFactory.getLogger('StatsService');

  constructor(private readonly prisma: PrismaClient) {}

  async initialize(): Promise<void> {
    this.logger.info('StatsService initialized');
  }

  /** Logs song playback to detailed history table */
  async logPlayback(
    userId: string,
    title: string,
    author: string,
    durationMs: number,
  ): Promise<void> {
    try {
      await this.prisma.listeningHistory.create({
        data: {
          userId,
          trackTitle: title,
          author,
          durationMs,
        },
      });
      this.logger.debug({ userId, title }, 'Logged playback stats');
    } catch (err) {
      this.logger.error({ err, userId, title }, 'Failed to log playback statistics');
    }
  }

  /** Retrieve top listeners leaderboard */
  async getTopListenersLeaderboard(
    timeframe: 'day' | 'week' | 'month' | 'all' = 'all',
    limit = 10,
  ): Promise<any[]> {
    const sinceDate = this.getDateForTimeframe(timeframe);

    return this.prisma.listeningHistory.groupBy({
      by: ['userId'] as any,
      _count: {
        id: true,
      },
      _sum: {
        durationMs: true,
      },
      where: sinceDate ? { playedAt: { gte: sinceDate } } : {},
      orderBy: {
        _sum: {
          durationMs: 'desc',
        },
      },
      take: limit,
    } as any);
  }

  /** Retrieve top songs leaderboard */
  async getTopSongsLeaderboard(
    timeframe: 'day' | 'week' | 'month' | 'all' = 'all',
    limit = 10,
  ): Promise<any[]> {
    const sinceDate = this.getDateForTimeframe(timeframe);

    return this.prisma.listeningHistory.groupBy({
      by: ['trackTitle', 'author'] as any,
      _count: {
        id: true,
      },
      where: sinceDate ? { playedAt: { gte: sinceDate } } : {},
      orderBy: {
        _count: {
          id: 'desc',
        },
      },
      take: limit,
    } as any);
  }

  /** Get user stats summary */
  async getUserStats(userId: string): Promise<any> {
    const totalPlays = await this.prisma.listeningHistory.count({
      where: { userId },
    });

    const sumResult = await this.prisma.listeningHistory.aggregate({
      _sum: {
        durationMs: true,
      },
      where: { userId },
    });

    const totalDuration = sumResult._sum.durationMs || 0;

    const topTracks = await this.prisma.listeningHistory.groupBy({
      by: ['trackTitle', 'author'],
      _count: { id: true },
      where: { userId },
      orderBy: { _count: { id: 'desc' } },
      take: 5,
    });

    const topArtists = await this.prisma.listeningHistory.groupBy({
      by: ['author'],
      _count: { id: true },
      where: { userId },
      orderBy: { _count: { id: 'desc' } },
      take: 5,
    });

    return {
      userId,
      totalPlays,
      totalDurationHours: Math.round((totalDuration / 3600000) * 10) / 10,
      topTracks: topTracks.map((t: any) => ({
        title: t.trackTitle,
        artist: t.author,
        plays: t._count.id,
      })),
      topArtists: topArtists.map((a: any) => ({ artist: a.author, plays: a._count.id })),
    };
  }

  private getDateForTimeframe(timeframe: 'day' | 'week' | 'month' | 'all'): Date | null {
    const date = new Date();
    switch (timeframe) {
      case 'day':
        date.setDate(date.getDate() - 1);
        return date;
      case 'week':
        date.setDate(date.getDate() - 7);
        return date;
      case 'month':
        date.setMonth(date.getMonth() - 1);
        return date;
      case 'all':
      default:
        return null;
    }
  }
}
