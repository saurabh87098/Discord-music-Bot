import type { Track } from 'lavalink-client';

// ── Time formatting ───────────────────────────────────────────────────────────

/**
 * Format milliseconds into a human-readable duration string.
 * @example formatMs(90000) → "1:30"
 */
export function formatMs(ms: number): string {
  if (!ms || ms < 0) return '0:00';
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Parse a user-provided position string (mm:ss or ss) into milliseconds.
 * Returns null if the format is invalid.
 * @example parsePosition("1:30") → 90000
 * @example parsePosition("90") → 90000
 */
export function parsePosition(input: string): number | null {
  const trimmed = input.trim();

  // mm:ss or h:mm:ss
  const colonMatch = /^(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(trimmed);
  if (colonMatch) {
    const parts = colonMatch.slice(1).filter(Boolean).map(Number);
    if (parts.length === 2) {
      const [m, s] = parts as [number, number];
      if (s >= 60) return null;
      return (m * 60 + s) * 1000;
    }
    if (parts.length === 3) {
      const [h, m, s] = parts as [number, number, number];
      if (m >= 60 || s >= 60) return null;
      return (h * 3600 + m * 60 + s) * 1000;
    }
  }

  // Raw seconds
  const secondsMatch = /^\d+$/.exec(trimmed);
  if (secondsMatch) {
    return parseInt(trimmed, 10) * 1000;
  }

  return null;
}

/**
 * Build an ASCII progress bar for the current track position.
 * @example progressBar(30000, 60000, 12) → "▬▬▬🔘▬▬▬▬▬▬ 0:30 / 1:00"
 */
export function progressBar(position: number, duration: number, length = 14): string {
  if (!duration || duration <= 0) return '─'.repeat(length);
  const ratio = Math.min(position / duration, 1);
  const filled = Math.round(ratio * length);
  const empty = length - filled;
  const bar = '▬'.repeat(filled) + '🔘' + '▬'.repeat(Math.max(0, empty - 1));
  return `\`${bar}\` \`${formatMs(position)} / ${formatMs(duration)}\``;
}

/**
 * Truncate a string to a maximum length, appending "…" if needed.
 */
export function truncate(str: string, maxLength: number): string {
  if (str.length <= maxLength) return str;
  return str.slice(0, maxLength - 1) + '…';
}

/**
 * Format a track's requester as a mention or username.
 */
export function formatRequester(requester: unknown): string {
  if (!requester || typeof requester !== 'object') return 'Unknown';
  const r = requester as Record<string, unknown>;
  if (typeof r.id === 'string' && typeof r.username === 'string') {
    return `<@${r.id}>`;
  }
  return 'Unknown';
}

/**
 * Get the YouTube thumbnail URL for a track (if available).
 */
export function getTrackThumbnail(track: Track): string | null {
  // lavalink-client exposes artworkUrl on track.info
  if (track.info.artworkUrl) return track.info.artworkUrl;
  // Fallback: construct from YouTube video ID
  if (track.info.uri?.includes('youtube.com') || track.info.uri?.includes('youtu.be')) {
    const match = /(?:v=|youtu\.be\/)([^&?/]+)/.exec(track.info.uri);
    if (match?.[1]) {
      return `https://img.youtube.com/vi/${match[1]}/mqdefault.jpg`;
    }
  }
  return null;
}

/**
 * Determine the emoji for a source platform.
 */
export function sourcePlatformEmoji(track: Track): string {
  const uri = track.info.uri ?? '';
  if (uri.includes('youtube.com') || uri.includes('youtu.be')) return '🎬';
  if (uri.includes('soundcloud.com')) return '☁️';
  if (uri.includes('archive.org')) return '📚';
  if (track.info.isStream) return '📻';
  return '🎵';
}

/**
 * Format a volume level as a visual bar string.
 * @example volumeBar(75) → "🔊 ████████░░░░ 75%"
 */
export function volumeBar(volume: number): string {
  const clamped = Math.max(0, Math.min(100, volume));
  const filled = Math.round(clamped / 10);
  const empty = 10 - filled;
  const emoji = clamped === 0 ? '🔇' : clamped < 30 ? '🔈' : clamped < 70 ? '🔉' : '🔊';
  return `${emoji} \`${'█'.repeat(filled)}${'░'.repeat(empty)}\` **${clamped}%**`;
}
