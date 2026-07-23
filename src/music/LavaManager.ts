import { env } from '@config/env.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import type { Client } from 'discord.js';
import { LavalinkManager } from 'lavalink-client';

const logger = LoggerFactory.getLogger('LavaManager');

let _instance: LavalinkManager | null = null;

/**
 * Initializes and returns the singleton Lavalink manager.
 *
 * Must be called AFTER `client.login()` so that `client.user` is populated.
 * Registers the `raw` event handler on the Discord client to forward voice
 * gateway events to Lavalink.
 */
export function initLavaManager(discordClient: Client): LavalinkManager {
  if (_instance) return _instance;

  _instance = new LavalinkManager({
    nodes: [
      {
        id: env.LAVALINK_IDENTIFIER,
        host: env.LAVALINK_HOST,
        port: env.LAVALINK_PORT,
        authorization: env.LAVALINK_PASSWORD,
        secure: env.LAVALINK_SECURE,
        // Retry up to 10 times with 5s delay between attempts
        retryAmount: 10,
        retryDelay: 5000,
      },
    ],

    // Send voice gateway payloads to the correct shard
    sendToShard: (guildId: string, payload: any) => {
      const guild = discordClient.guilds.cache.get(guildId);
      if (guild) {
        guild.shard.send(payload);
      } else {
        logger.warn(
          { guildId },
          'LavaManager: Guild not found in cache for voice payload — shard may not be ready',
        );
      }
    },

    client: {
      id: discordClient.user?.id ?? 'phoenix',
      username: discordClient.user?.username ?? 'Phoenix',
    },

    playerOptions: {
      // Use native volume endpoint, not a filter
      applyVolumeAsFilter: false,
      // Position polling interval (ms).
      // 500ms is sufficient for smooth UI updates — the authoritative position
      // comes from Lavalink's playerUpdate packet (every 5s). Keeping this at
      // 150ms puts unnecessary pressure on Node's single-threaded event loop
      // and directly competes with WebSocket frame delivery, causing stutters.
      clientBasedPositionUpdateInterval: 500,
      // Default search platform
      defaultSearchPlatform: 'ytsearch',
      // Prevent audio clipping: volume 100 = Lavalink 75
      volumeDecrementer: 0.75,

      onDisconnect: {
        // Reconnect to voice channel automatically on unexpected disconnect
        autoReconnect: true,
        // Only reconnect if there are tracks to play (prevents ghost players)
        autoReconnectOnlyWithTracks: true,
        // Do NOT destroy the player on disconnect — we want to recover
        destroyPlayer: false,
      },

      onEmptyQueue: {
        // Destroy the player 5 minutes after the queue empties (if no autoplay adds tracks)
        // This is the internal lavalink-client timer — our queueEnd handler runs first
        destroyAfterMs: 5 * 60 * 1_000,
      },
    },

    queueOptions: {
      // Keep last 25 tracks in history for /back command
      maxPreviousTracks: 25,
    },

    advancedOptions: {
      enableDebugEvents: env.NODE_ENV === 'development',
    },
  });

  // CRITICAL: Forward all Discord raw gateway events to Lavalink
  // Delivers VOICE_SERVER_UPDATE and VOICE_STATE_UPDATE packets
  discordClient.on('raw', (d: unknown) => {
    _instance?.sendRawData(d as Parameters<LavalinkManager['sendRawData']>[0]).catch((err) => {
      logger.debug({ err }, 'sendRawData error — usually harmless during reconnect');
    });
  });

  logger.info(
    {
      host: env.LAVALINK_HOST,
      port: env.LAVALINK_PORT,
      identifier: env.LAVALINK_IDENTIFIER,
      secure: env.LAVALINK_SECURE,
    },
    'LavaManager configured',
  );

  return _instance;
}

/**
 * Returns the existing singleton. Throws if not yet initialized.
 */
export function getLavaManager(): LavalinkManager {
  if (!_instance) {
    throw new Error('LavaManager has not been initialized. Call initLavaManager() first.');
  }
  return _instance;
}

export type { LavalinkManager };
