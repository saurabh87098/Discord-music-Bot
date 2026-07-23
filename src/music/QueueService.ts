import { CacheService } from '@infrastructure/cache/RedisClient.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import type { Player, Track } from 'lavalink-client';

const logger = LoggerFactory.getLogger('QueueService');

/** Per-guild player state stored in Redis for recovery */
export interface PersistedPlayerState {
  guildId: string;
  voiceChannelId: string;
  textChannelId: string;
  volume: number;
  isPaused: boolean;
  savedAt: number;
}

export interface ActiveMessageState {
  channelId: string;
  messageId: string;
  trackUri: string;
  playbackSessionId: string;
}

/** Volume key prefix */
const VOLUME_KEY = (guildId: string) => `volume:${guildId}`;
const STATE_KEY = (guildId: string) => `player-state:${guildId}`;
const TEXT_CHANNEL_KEY = (guildId: string) => `text-channel:${guildId}`;
const ACTIVE_MESSAGE_KEY = (guildId: string) => `active-message:${guildId}`;
const PLAYBACK_SESSION_KEY = (guildId: string) => `playback-session:${guildId}`;

const STATE_TTL = 60 * 60 * 24; // 24 hours

/**
 * QueueService — manages per-guild Redis state that complements
 * the in-memory queue inside the Lavalink player.
 *
 * Responsibilities:
 * - Volume persistence
 * - Text channel persistence (for "now playing" messages)
 * - Player state snapshots for recovery
 *
 * The actual track queue is managed by lavalink-client's built-in
 * queue system (player.queue), which offers history, shuffle, etc.
 */
export class QueueService {
  private readonly cache: CacheService;

  constructor() {
    this.cache = new CacheService('phoenix');
  }

  // ── Volume ────────────────────────────────────────────────────────────────

  /** Persist a guild's volume setting (survives bot restarts) */
  async saveVolume(guildId: string, volume: number): Promise<void> {
    await this.cache.set(VOLUME_KEY(guildId), volume, STATE_TTL);
  }

  /** Retrieve saved volume, defaulting to 80 */
  async getVolume(guildId: string): Promise<number> {
    const saved = await this.cache.get<number>(VOLUME_KEY(guildId));
    return saved ?? 80;
  }

  // ── Text Channel ─────────────────────────────────────────────────────────

  /** Persist which text channel to send "now playing" messages to */
  async saveTextChannel(guildId: string, channelId: string): Promise<void> {
    await this.cache.set(TEXT_CHANNEL_KEY(guildId), channelId, STATE_TTL);
  }

  /** Get the saved text channel ID */
  async getTextChannel(guildId: string): Promise<string | null> {
    return this.cache.get<string>(TEXT_CHANNEL_KEY(guildId));
  }

  // ── Player State ─────────────────────────────────────────────────────────

  /** Snapshot player state for crash recovery */
  async savePlayerState(player: Player): Promise<void> {
    const state: PersistedPlayerState = {
      guildId: player.guildId,
      voiceChannelId: player.voiceChannelId ?? '',
      textChannelId: player.textChannelId ?? '',
      volume: player.volume,
      isPaused: player.paused,
      savedAt: Date.now(),
    };
    await this.cache.set(STATE_KEY(player.guildId), state, STATE_TTL);
    logger.debug({ guildId: player.guildId }, 'Player state saved');
  }

  /** Load a previously persisted player state */
  async loadPlayerState(guildId: string): Promise<PersistedPlayerState | null> {
    return this.cache.get<PersistedPlayerState>(STATE_KEY(guildId));
  }

  /** Clear persisted state (called on stop/destroy) */
  async clearPlayerState(guildId: string): Promise<void> {
    await this.cache.del(STATE_KEY(guildId));
    logger.debug({ guildId }, 'Player state cleared');
  }

  // ── Active Message & Playback Session ───────────────────────────────────

  async saveActiveMessage(guildId: string, state: ActiveMessageState): Promise<void> {
    await this.cache.set(ACTIVE_MESSAGE_KEY(guildId), state, STATE_TTL);
  }

  async getActiveMessage(guildId: string): Promise<ActiveMessageState | null> {
    return this.cache.get<ActiveMessageState>(ACTIVE_MESSAGE_KEY(guildId));
  }

  async deleteActiveMessage(guildId: string): Promise<void> {
    await this.cache.del(ACTIVE_MESSAGE_KEY(guildId));
  }

  async savePlaybackSession(guildId: string, sessionId: string): Promise<void> {
    await this.cache.set(PLAYBACK_SESSION_KEY(guildId), sessionId, STATE_TTL);
  }

  async getPlaybackSession(guildId: string): Promise<string | null> {
    return this.cache.get<string>(PLAYBACK_SESSION_KEY(guildId));
  }

  async clearPlaybackSession(guildId: string): Promise<void> {
    await this.cache.del(PLAYBACK_SESSION_KEY(guildId));
  }

  // ── Queue formatting helper ───────────────────────────────────────────────

  /**
   * Build a formatted queue summary for display.
   * Returns top N tracks (after current) with numbering.
   */
  formatQueueSummary(tracks: Track[], limit = 10): string {
    if (tracks.length === 0) return '*Queue is empty*';
    const display = tracks.slice(0, limit);
    const lines = display.map(
      (t, i) => `\`${i + 1}.\` [${t.info.title}](${t.info.uri}) — \`${formatMs(t.info.duration)}\``,
    );
    if (tracks.length > limit) {
      lines.push(`\n*...and ${tracks.length - limit} more tracks*`);
    }
    return lines.join('\n');
  }
}

function formatMs(ms: number): string {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}
