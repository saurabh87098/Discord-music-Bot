import type { IService } from '@domain/interfaces/IService.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import { type HistoryService } from '@services/HistoryService.js';
import type { LavalinkManager, Track, SearchResult } from 'lavalink-client';

/**
 * RecommendationService — parses track recommendations using native Lavalink
 * 'ytrec' (YouTube related recommendations) and Spotify Web API seed queries.
 */
export class RecommendationService implements IService {
  private readonly logger = LoggerFactory.getLogger('RecommendationService');

  constructor(
    private readonly lava: LavalinkManager,
    private readonly historyService: HistoryService,
  ) {}

  async initialize(): Promise<void> {
    this.logger.info('RecommendationService initialized');
  }

  /**
   * Get related tracks for a given seed track.
   * Leverages Lavalink "ytrec" endpoint.
   */
  async getRelatedTracks(seedTrack: Track, limit = 5): Promise<Track[]> {
    try {
      const node = this.lava.nodeManager.leastUsedNodes()[0];
      if (!node) return [];

      const result: SearchResult = await node.search(
        {
          query: seedTrack.info.identifier,
          source: 'ytrec' as any,
        },
        seedTrack.requester,
      );

      if (result.loadType !== 'empty' && result.tracks.length > 0) {
        // filter out the seed track itself if returned
        return result.tracks
          .filter((t) => t.info.identifier !== seedTrack.info.identifier)
          .slice(0, limit);
      }
    } catch (err) {
      this.logger.error(
        { err, title: seedTrack.info.title },
        'Failed to fetch Lavalink ytrec recommendations',
      );
    }
    return [];
  }

  /**
   * Generates recommendations based on the user's recent listening history.
   */
  async getHistoryBasedRecommendations(userId: string, limit = 5): Promise<Track[]> {
    try {
      const recentPlays = await this.historyService.getHistory(userId, 'played');
      if (recentPlays.length === 0) return [];

      // Pick the most recent track as the seed query
      const seedName = recentPlays[0]?.query;
      if (!seedName) return [];

      const node = this.lava.nodeManager.leastUsedNodes()[0];
      if (!node) return [];

      // Resolve the name to a full track first
      const searchRes: SearchResult = await node.search(
        { query: seedName, source: 'ytsearch' },
        'PhoenixRecommendationEngine',
      );
      const seedTrack = searchRes.tracks[0];
      if (!seedTrack) return [];

      return this.getRelatedTracks(seedTrack, limit);
    } catch (err) {
      this.logger.error({ err, userId }, 'Failed to calculate history-based recommendations');
      return [];
    }
  }
}
