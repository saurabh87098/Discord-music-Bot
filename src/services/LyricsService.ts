import type { IService } from '@domain/interfaces/IService.js';
import { CacheService } from '@infrastructure/cache/RedisClient.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';

const CACHE_TTL = 86400; // 24 hours

export interface LyricsData {
  title: string;
  artist: string;
  album?: string;
  lyrics: string; // Plain text
  synced?: string; // LRC format
}

/**
 * LyricsService — searches, resolves, and caches lyrics data
 * from public provider LRCLib.
 */
export class LyricsService implements IService {
  private readonly logger = LoggerFactory.getLogger('LyricsService');
  private readonly cache = new CacheService('lyrics');

  async initialize(): Promise<void> {
    this.logger.info('LyricsService initialized');
  }

  /** Find lyrics automatically for a track using LRCLib API */
  async getLyricsForTrack(
    title: string,
    artist: string,
    durationMs?: number,
  ): Promise<LyricsData | null> {
    const cleanTitle = title.replace(/\([^)]*\)|\[[^\]]*\]/g, '').trim();
    const cacheKey = `track:${cleanTitle.toLowerCase()}:${artist.toLowerCase()}`;

    return this.cache.remember<LyricsData | null>(cacheKey, CACHE_TTL, async () => {
      try {
        let url = `https://lrclib.net/api/get?track_name=${encodeURIComponent(cleanTitle)}&artist_name=${encodeURIComponent(artist)}`;
        if (durationMs) {
          url += `&duration=${Math.floor(durationMs / 1000)}`;
        }

        const res = await fetch(url, {
          headers: { 'User-Agent': 'Phoenix Bot (https://github.com)' },
        });
        if (!res.ok) return null;

        const data = (await res.json()) as any;
        if (!data.plainLyrics) return null;

        return {
          title: data.trackName || title,
          artist: data.artistName || artist,
          album: data.albumName,
          lyrics: data.plainLyrics,
          synced: data.syncedLyrics || undefined,
        };
      } catch (err) {
        this.logger.error(
          { err, title: cleanTitle, artist },
          'Failed to fetch lyrics automatically',
        );
        return null;
      }
    });
  }

  /** Manual search lookup for a query string */
  async searchLyrics(query: string): Promise<LyricsData | null> {
    const cacheKey = `search:${query.toLowerCase()}`;

    return this.cache.remember<LyricsData | null>(cacheKey, CACHE_TTL, async () => {
      try {
        const url = `https://lrclib.net/api/search?q=${encodeURIComponent(query)}`;
        const res = await fetch(url, {
          headers: { 'User-Agent': 'Phoenix Bot (https://github.com)' },
        });
        if (!res.ok) return null;

        const data = (await res.json()) as any;
        if (!Array.isArray(data) || data.length === 0) return null;

        const match = data.find((d) => d.plainLyrics);
        if (!match) return null;

        return {
          title: match.trackName,
          artist: match.artistName,
          album: match.albumName,
          lyrics: match.plainLyrics,
          synced: match.syncedLyrics || undefined,
        };
      } catch (err) {
        this.logger.error({ err, query }, 'Failed to search lyrics manually');
        return null;
      }
    });
  }
}
