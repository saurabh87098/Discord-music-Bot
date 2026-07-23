/**
 * Guild domain entity.
 *
 * This is a pure TypeScript type — it has NO dependency on Prisma.
 * Repository interfaces use this type; Prisma types are only used
 * inside the infrastructure (repository implementation) layer.
 */
export interface GuildEntity {
  id: string;
  discordId: string;
  name: string;
  iconUrl: string | null;
  ownerId: string;
  locale: string;
  prefix: string;
  isActive: boolean;
  settings: GuildSettings;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Guild-specific settings stored as a JSON column.
 * All fields are optional — defaults are applied in the service layer.
 */
export interface GuildSettings {
  /** Maximum queue size (default: 100) */
  maxQueueSize?: number;
  /** Default volume 0–100 (default: 80) */
  defaultVolume?: number;
  /** Whether to announce now-playing in the text channel */
  announceNowPlaying?: boolean;
  /** Channel ID to restrict music commands to */
  djChannelId?: string | null;
  /** Role IDs allowed to use DJ commands */
  djRoleIds?: string[];
  /** Whether to auto-disconnect after queue ends */
  autoDisconnect?: boolean;
  /** Timeout (minutes) before auto-disconnect (default: 5) */
  autoDisconnectTimeout?: number;
}

/**
 * Default guild settings applied when a guild is first created.
 */
export const DEFAULT_GUILD_SETTINGS: Required<GuildSettings> = {
  maxQueueSize: 100,
  defaultVolume: 80,
  announceNowPlaying: true,
  djChannelId: null,
  djRoleIds: [],
  autoDisconnect: true,
  autoDisconnectTimeout: 5,
};
