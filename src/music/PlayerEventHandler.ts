import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import { MusicService } from '@music/MusicService.js';
import { type QueueService } from '@music/QueueService.js';
import { MusicEmbeds } from '@music/utils/MusicEmbeds.js';
import { type HistoryService } from '@services/HistoryService.js';
import { type StatsService } from '@services/StatsService.js';
import { createEmbed } from '@utils/embed.js';
import { type Client, type TextChannel, ActionRowBuilder } from 'discord.js';

import type {
  LavalinkManager,
  Player,
  Track,
  TrackEndEvent,
  TrackExceptionEvent,
  TrackStartEvent,
  TrackStuckEvent,
  UnresolvedTrack,
} from 'lavalink-client';

const logger = LoggerFactory.getLogger('PlayerEventHandler');

/**
 * PlayerEventHandler — wires all Lavalink player and node events to
 * Discord actions (sending embeds, logging, queue advancement).
 *
 * IMPORTANT: All event signatures must match lavalink-client v2.x exactly.
 * Event signatures: (player, track, payload) — never assume fewer args.
 *
 * Call `PlayerEventHandler.attach(...)` once during bootstrap, AFTER lava.init().
 */
export class PlayerEventHandler {
  private static musicService: MusicService;

  public static async disableActiveMessage(discordClient: Client, guildId: string): Promise<void> {
    const active = await PlayerEventHandler.musicService.getActiveMessage(guildId);
    if (!active) return;
    await PlayerEventHandler.musicService.deleteActiveMessage(guildId);

    try {
      const channel = discordClient.channels.cache.get(active.channelId) as TextChannel | undefined;
      if (!channel?.isTextBased()) return;

      const message = await channel.messages.fetch(active.messageId).catch(() => null);
      if (!message) return;

      const disabledRows = message.components.map((row) => {
        const newRow = ActionRowBuilder.from(row);
        newRow.components.forEach((component: any) => {
          component.setDisabled(true);
        });
        return newRow;
      });

      await message.edit({ components: disabledRows as any }).catch(() => null);
      logger.info(
        { guildId, messageId: active.messageId },
        '🗑 Disabled active Now Playing message controls',
      );
    } catch (err) {
      logger.warn({ err, guildId }, 'Failed to disable active Now Playing message');
    }
  }

  private constructor() {}

  static attach(
    lava: LavalinkManager,
    discordClient: Client,
    queueService: QueueService,
    historyService: HistoryService,
    musicService: MusicService,
    statsService?: StatsService,
  ): void {
    PlayerEventHandler.musicService = musicService;
    // ── Track Lifecycle ─────────────────────────────────────────────────────

    // NOTE: lavalink-client v2.x emits (player, track, payload) for all track events
    lava.on('trackStart', (player: Player, track: Track | null, payload: TrackStartEvent) => {
      if (!track) {
        logger.warn({ guildId: player.guildId }, 'trackStart fired with null track — ignoring');
        return;
      }

      // Disable previous Now Playing controls
      PlayerEventHandler.disableActiveMessage(discordClient, player.guildId).catch(() => {});

      logger.info(
        {
          guildId: player.guildId,
          title: track.info.title,
          author: track.info.author,
          uri: track.info.uri,
          source: track.info.sourceName,
          duration: track.info.duration,
          isStream: track.info.isStream,
          nodeId: player.node?.id,
          queueDepth: player.queue.tracks.length,
          position: player.position,
        },
        '▶ Track started',
      );

      // Fire-and-forget with explicit error logging — never silent
      PlayerEventHandler.sendNowPlaying(discordClient, player, track, queueService).catch((err) =>
        logger.error(
          { err, guildId: player.guildId, title: track.info.title },
          'Failed to send now-playing embed',
        ),
      );

      // Log played track to user history
      const requesterId = (track.requester as any)?.id;
      if (requesterId) {
        historyService
          .addPlayedTrack(requesterId, track.info.title, track.info.author)
          .catch((err) =>
            logger.warn({ err, requesterId }, 'Failed to log played track to history'),
          );

        if (statsService) {
          statsService
            .logPlayback(
              requesterId,
              track.info.title,
              track.info.author || 'Unknown',
              track.info.duration || 0,
            )
            .catch((err) => logger.warn({ err, requesterId }, 'Failed to log playback stats'));
        }
      }
    });

    lava.on('trackEnd', (player: Player, track: Track | null, payload: TrackEndEvent) => {
      logger.debug(
        {
          guildId: player.guildId,
          title: track?.info?.title ?? 'unknown',
          reason: payload?.reason,
          queueDepth: player.queue.tracks.length,
          nodeId: player.node?.id,
        },
        '⏹ Track ended',
      );
      // lavalink-client handles automatic queue advancement internally
    });

    lava.on(
      'trackError',
      (player: Player, track: Track | UnresolvedTrack | null, payload: TrackExceptionEvent) => {
        const errorMsg = payload?.exception?.message ?? 'Unknown error';
        const severity = payload?.exception?.severity ?? 'UNKNOWN';

        logger.error(
          {
            guildId: player.guildId,
            title: (track as Track)?.info?.title ?? 'unknown',
            uri: (track as Track)?.info?.uri ?? 'unknown',
            source: (track as Track)?.info?.sourceName ?? 'unknown',
            error: errorMsg,
            severity,
            cause: payload?.exception?.cause,
            nodeId: player.node?.id,
            queueDepth: player.queue.tracks.length,
            voiceChannelId: player.voiceChannelId,
          },
          '❌ Track error',
        );

        if (track) {
          PlayerEventHandler.sendErrorEmbed(
            discordClient,
            player,
            track as Track,
            `${errorMsg} (Severity: ${severity})`,
          ).catch((err) =>
            logger.warn({ err, guildId: player.guildId }, 'Failed to send track error embed'),
          );
        }
      },
    );

    lava.on('trackStuck', (player: Player, track: Track | null, payload: TrackStuckEvent) => {
      logger.warn(
        {
          guildId: player.guildId,
          title: track?.info?.title ?? 'unknown',
          thresholdMs: payload?.thresholdMs,
          nodeId: player.node?.id,
          queueDepth: player.queue.tracks.length,
          position: player.position,
          voiceChannelId: player.voiceChannelId,
        },
        '⚠️ Track stuck',
      );

      if (track) {
        PlayerEventHandler.sendStuckEmbed(discordClient, player, track).catch((err) =>
          logger.warn({ err, guildId: player.guildId }, 'Failed to send track stuck embed'),
        );
      }
    });

    // queueEnd signature in lavalink-client v2.x: (player, track, payload)
    lava.on(
      'queueEnd',
      (
        player: Player,
        track: Track | UnresolvedTrack | null,
        payload: TrackEndEvent | TrackStuckEvent | TrackExceptionEvent,
      ) => {
        // Disable previous Now Playing controls
        PlayerEventHandler.disableActiveMessage(discordClient, player.guildId).catch(() => {});

        // Clear playback session ID
        player.set('playbackSessionId', undefined);
        queueService.clearPlaybackSession(player.guildId).catch(() => {});

        logger.info(
          {
            guildId: player.guildId,
            lastTrack: (track as Track)?.info?.title ?? 'unknown',
            reason: (payload as TrackEndEvent)?.reason,
            autoplay: player.get('autoplay'),
            previousCount: player.queue.previous.length,
            nodeId: player.node?.id,
          },
          '📭 Queue ended',
        );

        const isAutoplay = player.get('autoplay') === true;

        if (isAutoplay && player.queue.previous.length > 0) {
          PlayerEventHandler.handleAutoplay(discordClient, player, queueService).catch((err) =>
            logger.error({ err, guildId: player.guildId }, 'Autoplay resolution failed'),
          );
        } else {
          PlayerEventHandler.sendQueueEndEmbed(discordClient, player, queueService).catch((err) =>
            logger.warn({ err, guildId: player.guildId }, 'Failed to send queue end embed'),
          );
        }
      },
    );

    // ── Player Lifecycle ────────────────────────────────────────────────────

    lava.on('playerCreate', (player: Player) => {
      logger.info(
        {
          guildId: player.guildId,
          voiceChannelId: player.voiceChannelId,
          textChannelId: player.textChannelId,
          nodeId: player.node?.id,
        },
        '✅ Player created',
      );
    });

    lava.on('playerDestroy', (player: Player, destroyReason?: string) => {
      // Disable previous Now Playing controls
      PlayerEventHandler.disableActiveMessage(discordClient, player.guildId).catch(() => {});

      // Clear playback session ID
      player.set('playbackSessionId', undefined);
      queueService.clearPlaybackSession(player.guildId).catch(() => {});

      logger.info(
        {
          guildId: player.guildId,
          reason: destroyReason,
          nodeId: player.node?.id,
        },
        '🗑 Player destroyed',
      );

      queueService
        .clearPlayerState(player.guildId)
        .catch((err) =>
          logger.warn({ err, guildId: player.guildId }, 'Failed to clear player state on destroy'),
        );
    });

    // ── Node Lifecycle ──────────────────────────────────────────────────────

    lava.nodeManager.on('connect', (node: any) => {
      logger.info(
        { nodeId: node.id, host: node.options?.host, port: node.options?.port },
        '🟢 Lavalink node connected',
      );
    });

    lava.nodeManager.on('disconnect', (node: any, reason: any) => {
      logger.warn(
        {
          nodeId: node.id,
          code: reason?.code,
          reason: reason?.reason,
          wasClean: reason?.wasClean,
        },
        '🔴 Lavalink node disconnected',
      );
    });

    lava.nodeManager.on('error', (node: any, error: any) => {
      logger.error(
        {
          nodeId: node.id,
          err: error instanceof Error ? { message: error.message, stack: error.stack } : error,
        },
        '💥 Lavalink node error',
      );
    });

    lava.nodeManager.on('reconnecting', (node: any) => {
      logger.info({ nodeId: node.id }, '🔄 Lavalink node reconnecting...');
    });

    lava.nodeManager.on('reconnectinprogress', (node: any) => {
      logger.info({ nodeId: node.id }, '🔄 Lavalink node reconnect in progress...');
    });

    lava.nodeManager.on('resumed', (node: any, payload: any, players: any) => {
      logger.info(
        { nodeId: node.id, resumedPlayerCount: players?.length ?? 0 },
        '🟢 Lavalink node session resumed',
      );
    });

    logger.info('PlayerEventHandler attached to Lavalink client');
  }

  // ── Embed dispatchers ───────────────────────────────────────────────────────

  private static async sendNowPlaying(
    discordClient: Client,
    player: Player,
    track: Track,
    queueService: QueueService,
  ): Promise<void> {
    const channelId = player.textChannelId ?? (await queueService.getTextChannel(player.guildId));
    if (!channelId) {
      logger.warn({ guildId: player.guildId }, 'No text channel available for now-playing embed');
      return;
    }

    const channel = discordClient.channels.cache.get(channelId) as TextChannel | undefined;
    if (!channel?.isTextBased()) {
      logger.warn(
        { guildId: player.guildId, channelId },
        'Text channel not in cache or not text-based for now-playing embed',
      );
      return;
    }

    // Ensure session ID is initialized and synced
    let sessionId = player.get<string | undefined>('playbackSessionId');
    if (!sessionId) {
      sessionId = `session_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      player.set('playbackSessionId', sessionId);
      await queueService.savePlaybackSession(player.guildId, sessionId);
      logger.info({ guildId: player.guildId, sessionId }, 'Initialized new playback session ID');
    }

    player.set('activeTrackUri', track.info.uri);

    const embed = MusicEmbeds.nowPlaying(track, player, discordClient);
    const buttons = MusicEmbeds.controlPanel(player);
    const selectMenus = MusicEmbeds.controlMenus(player);
    const components = [...buttons, ...selectMenus];

    const message = await channel.send({ embeds: [embed], components });
    await PlayerEventHandler.musicService.setActiveMessage(
      player.guildId,
      channel.id,
      message.id,
      track.info.uri,
      sessionId,
    );
  }

  private static async sendErrorEmbed(
    discordClient: Client,
    player: Player,
    track: Track,
    errorMessage: string,
  ): Promise<void> {
    const channel = discordClient.channels.cache.get(player.textChannelId ?? '') as
      | TextChannel
      | undefined;
    if (!channel?.isTextBased()) return;

    const embed = MusicEmbeds.trackError(track, errorMessage);
    await channel.send({ embeds: [embed] });
  }

  private static async sendStuckEmbed(
    discordClient: Client,
    player: Player,
    track: Track,
  ): Promise<void> {
    const channel = discordClient.channels.cache.get(player.textChannelId ?? '') as
      | TextChannel
      | undefined;
    if (!channel?.isTextBased()) return;

    const embed = MusicEmbeds.trackStuck(track);
    await channel.send({ embeds: [embed] });
  }

  private static async sendQueueEndEmbed(
    discordClient: Client,
    player: Player,
    queueService: QueueService,
  ): Promise<void> {
    const channelId = player.textChannelId ?? (await queueService.getTextChannel(player.guildId));
    if (!channelId) return;

    const channel = discordClient.channels.cache.get(channelId) as TextChannel | undefined;
    if (!channel?.isTextBased()) return;

    const embed = MusicEmbeds.queueEnd();
    await channel.send({ embeds: [embed] });
  }

  private static async handleAutoplay(
    discordClient: Client,
    player: Player,
    queueService: QueueService,
  ): Promise<void> {
    const lastTrack = player.queue.previous[0];
    if (!lastTrack) {
      logger.warn({ guildId: player.guildId }, 'Autoplay: no previous track available');
      return;
    }

    logger.info(
      {
        guildId: player.guildId,
        track: lastTrack.info.title,
        identifier: lastTrack.info.identifier,
      },
      'Autoplay triggered',
    );

    const channelId = player.textChannelId ?? (await queueService.getTextChannel(player.guildId));
    const channel = channelId ? (discordClient.channels.cache.get(channelId) as TextChannel) : null;

    // Try ytrec (YouTube recommended) first, then fall back to text search
    let searchResult = await player.node.search(
      { query: lastTrack.info.identifier, source: 'ytrec' as any },
      { id: 'autoplay', username: 'Phoenix Autoplay' },
    );

    if (
      searchResult.loadType === 'empty' ||
      searchResult.loadType === 'error' ||
      searchResult.tracks.length === 0
    ) {
      logger.debug(
        { guildId: player.guildId, loadType: searchResult.loadType },
        'Autoplay: ytrec returned no results, falling back to ytsearch',
      );
      const query = `${lastTrack.info.title} ${lastTrack.info.author}`;
      searchResult = await player.node.search(
        { query, source: 'ytsearch' },
        { id: 'autoplay', username: 'Phoenix Autoplay' },
      );
    }

    if (
      (searchResult.loadType === 'search' ||
        searchResult.loadType === 'playlist' ||
        searchResult.loadType === 'track') &&
      searchResult.tracks.length > 0
    ) {
      // Pick first result that differs from the last played track
      const nextTrack =
        searchResult.tracks.find((t) => t.info.uri !== lastTrack.info.uri) ||
        searchResult.tracks[0]!;

      await player.queue.add([nextTrack]);
      await player.play({ volume: player.volume, paused: false });

      logger.info(
        {
          guildId: player.guildId,
          nextTrack: nextTrack.info.title,
          uri: nextTrack.info.uri,
        },
        'Autoplay: next track queued and playing',
      );

      if (channel?.isTextBased()) {
        const embed = createEmbed('music')
          .setTitle('📻 Autoplay Activated')
          .setDescription(`Playing similar track: [${nextTrack.info.title}](${nextTrack.info.uri})`)
          .setFooter({ text: 'Phoenix Autoplay' });
        await channel.send({ embeds: [embed] });
      }
    } else {
      logger.warn(
        { guildId: player.guildId, loadType: searchResult.loadType },
        'Autoplay: could not find a next track — queue ended',
      );
      await PlayerEventHandler.sendQueueEndEmbed(discordClient, player, queueService);
    }
  }
}
