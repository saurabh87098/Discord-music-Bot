import { env } from '@config/env.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';

const logger = LoggerFactory.getLogger('SpotifyResolver');

export interface SpotifyTrack {
  title: string;
  artist: string;
}

export interface SpotifyResolveResult {
  type: 'track' | 'playlist' | 'album' | 'artist';
  name: string;
  tracks: SpotifyTrack[];
}

export class SpotifyResolver {
  private static accessToken: string | null = null;
  private static tokenExpiresAt = 0;

  /**
   * Parse a URL to see if it is a Spotify link.
   * Returns type and ID if matched.
   */
  static parseUrl(url: string) {
    const match =
      /https:\/\/open\.spotify\.com\/(track|playlist|album|artist)\/([a-zA-Z0-9]+)/i.exec(url);
    if (!match) return null;
    return {
      type: match[1]!.toLowerCase() as 'track' | 'playlist' | 'album' | 'artist',
      id: match[2]!,
    };
  }

  /**
   * Main entry point to resolve a Spotify URL.
   */
  static async resolve(url: string): Promise<SpotifyResolveResult | null> {
    const parsed = this.parseUrl(url);
    if (!parsed) return null;

    const { type, id } = parsed;

    try {
      const hasCreds = env.SPOTIFY_CLIENT_ID && env.SPOTIFY_CLIENT_SECRET;
      if (hasCreds) {
        logger.debug({ type, id }, 'Resolving Spotify link via Web API');
        return await this.resolveViaApi(type, id);
      } else {
        logger.debug({ type, id }, 'Resolving Spotify link via embed scraping');
        return await this.resolveViaScrape(type, id);
      }
    } catch (err) {
      logger.error({ err, url }, 'Failed to resolve Spotify URL');
      return null;
    }
  }

  /**
   * Resolve via Official Spotify Web API.
   */
  private static async resolveViaApi(
    type: 'track' | 'playlist' | 'album' | 'artist',
    id: string,
  ): Promise<SpotifyResolveResult> {
    const token = await this.getAccessToken();

    const fetchConfig = {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    };

    if (type === 'track') {
      const res = await fetch(`https://api.spotify.com/v1/tracks/${id}`, fetchConfig);
      if (!res.ok) throw new Error(`Spotify API error: ${res.statusText}`);
      const data = (await res.json()) as any;
      return {
        type: 'track',
        name: data.name,
        tracks: [
          {
            title: data.name,
            artist: data.artists.map((a: any) => a.name).join(', '),
          },
        ],
      };
    }

    if (type === 'playlist') {
      const res = await fetch(`https://api.spotify.com/v1/playlists/${id}`, fetchConfig);
      if (!res.ok) throw new Error(`Spotify API error: ${res.statusText}`);
      const data = (await res.json()) as any;
      const tracks: SpotifyTrack[] = data.tracks.items
        .filter((item: any) => item.track)
        .map((item: any) => ({
          title: item.track.name,
          artist: item.track.artists.map((a: any) => a.name).join(', '),
        }));
      return {
        type: 'playlist',
        name: data.name,
        tracks,
      };
    }

    if (type === 'album') {
      const res = await fetch(`https://api.spotify.com/v1/albums/${id}`, fetchConfig);
      if (!res.ok) throw new Error(`Spotify API error: ${res.statusText}`);
      const data = (await res.json()) as any;
      const tracks: SpotifyTrack[] = data.tracks.items.map((item: any) => ({
        title: item.name,
        artist: item.artists.map((a: any) => a.name).join(', '),
      }));
      return {
        type: 'album',
        name: data.name,
        tracks,
      };
    }

    if (type === 'artist') {
      const res = await fetch(
        `https://api.spotify.com/v1/artists/${id}/top-tracks?market=US`,
        fetchConfig,
      );
      if (!res.ok) throw new Error(`Spotify API error: ${res.statusText}`);
      const data = (await res.json()) as any;
      const tracks: SpotifyTrack[] = data.tracks.map((item: any) => ({
        title: item.name,
        artist: item.artists.map((a: any) => a.name).join(', '),
      }));
      return {
        type: 'artist',
        name: `Top Tracks by Artist`,
        tracks,
      };
    }

    throw new Error('Unsupported Spotify resource type');
  }

  /**
   * Obtain Client Credentials token.
   */
  private static async getAccessToken(): Promise<string> {
    if (this.accessToken && Date.now() < this.tokenExpiresAt) {
      return this.accessToken;
    }

    const auth = Buffer.from(`${env.SPOTIFY_CLIENT_ID}:${env.SPOTIFY_CLIENT_SECRET}`).toString(
      'base64',
    );
    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    });

    if (!res.ok) {
      throw new Error(`Spotify Auth Error: ${res.statusText}`);
    }

    const data = (await res.json()) as { access_token: string; expires_in: number };
    this.accessToken = data.access_token;
    this.tokenExpiresAt = Date.now() + data.expires_in * 1000 - 60000; // expires 1 min early
    logger.debug('New Spotify access token generated');
    return this.accessToken;
  }

  /**
   * Fallback scraper to resolve Spotify embed details.
   */
  private static async resolveViaScrape(
    type: 'track' | 'playlist' | 'album' | 'artist',
    id: string,
  ): Promise<SpotifyResolveResult> {
    // Fetch Spotify Embed page
    const embedUrl = `https://open.spotify.com/embed/${type}/${id}`;
    const res = await fetch(embedUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      },
    });

    if (!res.ok) {
      throw new Error(`Spotify embed fetch failed: ${res.statusText}`);
    }

    const html = await res.text();

    // ── Parse initial-state JSON embedded in script tag ───────────────────
    const jsonMatch = /<script id="initial-state" type="application\/json">([^<]+)<\/script>/i.exec(
      html,
    );
    if (jsonMatch?.[1]) {
      try {
        const state = JSON.parse(jsonMatch[1]);
        // Format changes depending on type
        // Usually Spotify Embed state is in: state.data
        const data = state.data;
        if (data) {
          if (type === 'track') {
            return {
              type: 'track',
              name: data.name,
              tracks: [
                {
                  title: data.name,
                  artist: data.artists.map((a: any) => a.name).join(', '),
                },
              ],
            };
          }
          if (type === 'album' || type === 'playlist') {
            const items = data.tracks?.items || [];
            const tracks = items.map((t: any) => {
              const tr = t.track || t;
              return {
                title: tr.name,
                artist: tr.artists?.map((a: any) => a.name).join(', ') || '',
              };
            });
            return {
              type,
              name: data.name,
              tracks,
            };
          }
        }
      } catch (e) {
        logger.warn({ err: e }, 'Failed to parse Spotify state JSON');
      }
    }

    // ── Fallback 2: Regex title scraper ──────────────────────────────────
    // Useful for tracks where embed structure might change
    const titleMatch = /<title>([^<]+)<\/title>/i.exec(html);
    if (titleMatch?.[1]) {
      const fullTitle = titleMatch[1]; // e.g. "Never Gonna Give You Up - song by Rick Astley | Spotify"
      const cleanTitle = fullTitle.replace(' | Spotify', '').trim();
      const parts = cleanTitle.split(' - song by ');
      if (parts.length === 2) {
        return {
          type: 'track',
          name: parts[0]!,
          tracks: [
            {
              title: parts[0]!,
              artist: parts[1]!,
            },
          ],
        };
      }
    }

    throw new Error('Could not parse Spotify embed metadata');
  }
}
