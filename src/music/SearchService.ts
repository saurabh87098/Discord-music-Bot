import { AppError } from '@domain/errors/AppError.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import { SpotifyResolver } from '@music/utils/SpotifyResolver.js';
import type { LavalinkManager, SearchResult, Track } from 'lavalink-client';

const logger = LoggerFactory.getLogger('SearchService');

/** Source platform identifiers recognized by Phoenix */
export type SearchSource =
  | 'youtube'
  | 'youtube-music'
  | 'soundcloud'
  | 'internet-archive'
  | 'radio';

/** User-facing source display names */
export const SOURCE_LABELS: Record<SearchSource, string> = {
  youtube: 'YouTube',
  'youtube-music': 'YouTube Music',
  soundcloud: 'SoundCloud',
  'internet-archive': 'Internet Archive',
  radio: 'Radio Stream',
};

/** Lavalink internal platform identifiers */
const PLATFORM_MAP: Record<SearchSource, string> = {
  youtube: 'ytsearch',
  'youtube-music': 'ytmsearch',
  soundcloud: 'scsearch',
  'internet-archive': 'http',
  radio: 'http',
};

/** Query prefix → platform auto-detection */
const PREFIX_MAP: [string, string][] = [
  ['ytm:', 'ytmsearch'],
  ['yt:', 'ytsearch'],
  ['sc:', 'scsearch'],
  ['ia:', 'http'],
];

const URL_REGEX = /^https?:\/\//i;

/** Structured result returned by SearchService */
export interface PhoenixSearchResult {
  type: 'track' | 'playlist' | 'search';
  tracks: Track[];
  playlistName?: string;
  playlistUrl?: string;
  source: string;
}

/**
 * SearchService — multi-source search with smart URL and prefix detection.
 *
 * Detection order:
 * 1. Spotify/Apple/Deezer URL → resolve metadata, search YT
 * 2. HTTP URL → direct load via Lavalink http source
 * 3. Query prefix (yt:, ytm:, sc:, ia:) → source-specific search
 * 4. `source` parameter override → forced platform
 * 5. Default → YouTube search (ytsearch:)
 */
export class SearchService {
  constructor(private readonly lava: LavalinkManager) {}

  /**
   * Search for tracks or load a URL.
   * @param query     - Song name, URL, or prefixed search
   * @param requester - Discord user (for attribution)
   * @param source    - Force a specific source (optional)
   */
  async search(
    query: string,
    requester: unknown,
    source?: SearchSource,
  ): Promise<PhoenixSearchResult> {
    const node = this.lava.nodeManager.leastUsedNodes()[0];
    if (!node) throw new AppError('No Lavalink nodes are available.', 'NO_LAVALINK_NODE');

    // ── 1. Intercept Spotify URLs ───────────────────────────────────────────
    if (/https:\/\/open\.spotify\.com/i.test(query)) {
      const spotifyResult = await SpotifyResolver.resolve(query);
      if (spotifyResult && spotifyResult.tracks.length > 0) {
        logger.info(
          { name: spotifyResult.name, count: spotifyResult.tracks.length },
          'Resolved Spotify metadata — searching YouTube counterparts',
        );

        // Fetch tracks sequentially or in small chunks (limit to top 100)
        const tracksToResolve = spotifyResult.tracks.slice(0, 100);
        const resolvedTracks: Track[] = [];

        // Search YouTube for each Spotify track metadata
        for (const track of tracksToResolve) {
          try {
            const searchQuery = `${track.artist} - ${track.title}`;
            const ytRaw: SearchResult = await node.search(
              { query: searchQuery, source: 'ytsearch' },
              requester,
            );
            if (ytRaw.loadType === 'search' && ytRaw.tracks.length > 0) {
              resolvedTracks.push(ytRaw.tracks[0]!);
            } else if (ytRaw.loadType === 'track') {
              resolvedTracks.push(ytRaw.tracks[0]!);
            }
          } catch {
            // Skip failed searches silently
          }
        }

        if (resolvedTracks.length === 0) {
          throw new AppError('Failed to resolve any Spotify tracks on YouTube.', 'NO_RESULTS');
        }

        const searchResult: PhoenixSearchResult = {
          type: spotifyResult.type === 'track' ? 'track' : 'playlist',
          tracks: resolvedTracks,
          source: 'spotify',
        };
        if (spotifyResult.type !== 'track' && spotifyResult.name) {
          searchResult.playlistName = spotifyResult.name;
        }
        return searchResult;
      }
    }

    // ── 2. Intercept Apple Music and Deezer URLs (Generic Title Scraper) ────
    if (/https:\/\/(music\.apple\.com|www\.deezer\.com)/i.test(query)) {
      try {
        const res = await fetch(query, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
        });
        if (res.ok) {
          const html = await res.text();
          const titleMatch = /<title>([^<]+)<\/title>/i.exec(html);
          if (titleMatch?.[1]) {
            const cleanTitle = titleMatch[1]
              .replace(' | Deezer', '')
              .replace(' on Apple Music', '')
              .trim();

            // Search YouTube for the parsed title
            const ytRaw: SearchResult = await node.search(
              { query: cleanTitle, source: 'ytsearch' },
              requester,
            );
            if (ytRaw.tracks.length > 0) {
              return {
                type: 'track',
                tracks: [ytRaw.tracks[0]!],
                source: query.includes('apple') ? 'apple-music' : 'deezer',
              };
            }
          }
        }
      } catch (err) {
        logger.warn({ err, query }, 'Failed to parse Apple/Deezer URL metadata');
      }
    }

    // ── 3. Standard Lavalink search flow ──────────────────────────────────
    let platform: string | undefined = undefined; // undefined = pass URL as-is to Lavalink

    if (URL_REGEX.test(query)) {
      // Let Lavalink auto-detect platform from URL.
      // youtube-source plugin handles youtube.com/youtu.be natively.
      // SoundCloud URLs are handled by built-in SC source.
      // Only explicitly set 'http' for non-platform streams (radio / archive).
      const isYouTube = /youtu\.be|youtube\.com/i.test(query);
      const isSoundCloud = /soundcloud\.com/i.test(query);
      if (!isYouTube && !isSoundCloud) {
        platform = 'http';
      }
      // For YouTube/SoundCloud URLs: platform stays undefined → query passed as-is
    } else if (source) {
      platform = PLATFORM_MAP[source];
    } else {
      // Check for user-typed prefix
      for (const [prefix, p] of PREFIX_MAP) {
        if (query.toLowerCase().startsWith(prefix)) {
          query = query.slice(prefix.length).trim();
          platform = p;
          break;
        }
      }
      // Default: YouTube search
      if (!platform) platform = 'ytsearch';
    }

    logger.debug({ query, platform: platform ?? 'auto-url' }, 'Searching via Lavalink');

    const searchQuery = platform ? { query, source: platform as any } : { query }; // URL passed as-is

    const raw: SearchResult = await node.search(searchQuery, requester);

    logger.debug(
      { loadType: raw.loadType, trackCount: raw.tracks.length, platform: platform ?? 'auto-url' },
      'Lavalink search result',
    );

    if (raw.loadType === 'error') {
      const errorMsg =
        (raw as any).data?.message ||
        'The source may be unavailable or the track is geo-restricted.';
      logger.error({ query, platform, loadType: raw.loadType, errorMsg }, 'Track load failed');
      throw new AppError(`Failed to load track: ${errorMsg}`, 'TRACK_LOAD_ERROR');
    }

    if (raw.loadType === 'empty') {
      logger.warn({ query, platform }, 'No results returned by Lavalink');
      throw new AppError(
        'No results found. Try a different search term or check if the URL is valid.',
        'NO_RESULTS',
      );
    }

    const result: PhoenixSearchResult = {
      type:
        raw.loadType === 'playlist' ? 'playlist' : raw.loadType === 'track' ? 'track' : 'search',
      tracks: raw.tracks,
      source: platform ?? 'auto-url',
    };

    if (raw.playlist?.name) result.playlistName = raw.playlist.name;
    if (raw.playlist?.uri) result.playlistUrl = raw.playlist.uri;

    return result;
  }

  /**
   * Autocomplete search — returns top 5 YouTube results for a partial query.
   * Used by /play autocomplete.
   *
   * @param query     - The partial search string from the user
   * @param requester - Discord user (for attribution)
   * @param signal    - AbortSignal; if aborted, returns [] to discard stale results
   */
  async autocomplete(query: string, requester: unknown, signal?: AbortSignal): Promise<Track[]> {
    if (query.trim().length < 2) return [];

    // If already aborted before we even start, bail immediately
    if (signal?.aborted) return [];

    try {
      const node = this.lava.nodeManager.leastUsedNodes()[0];
      if (!node) return [];

      const result: SearchResult = await node.search({ query, source: 'ytsearch' }, requester);

      // Discard results if a newer request has superseded this one
      if (signal?.aborted) return [];

      return result.tracks.slice(0, 5);
    } catch {
      return [];
    }
  }
}
