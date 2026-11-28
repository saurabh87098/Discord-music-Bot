import {
  progressBar,
  sourcePlatformEmoji,
  formatRequester,
  getTrackThumbnail,
  truncate,
} from '@music/utils/TrackUtils.js';
import { buildFilterMenu, buildEQSpeedMenu } from '@utils/DiscordValidation.js';
import { createEmbed } from '@utils/embed.js';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type EmbedBuilder,
  type Client,
  type StringSelectMenuBuilder,
} from 'discord.js';
import type { Player, Track } from 'lavalink-client';

/**
 * MusicEmbeds — builds premium-designed Discord embeds and control panels.
 *
 * Button customIds use the prefix `music:` so the interaction router can
 * identify them and dispatch to the correct handler.
 */
export class MusicEmbeds {
  /**
   * Generates a detailed "Now Playing" embed with a progress bar and player status.
   */
  static nowPlaying(track: Track, player: Player, client?: Client): EmbedBuilder {
    const embed = createEmbed('music', false)
      .setTitle(`${sourcePlatformEmoji(track)} Now Playing`)
      .setDescription(`[**${truncate(track.info.title, 55)}**](${track.info.uri})`)
      .setAuthor({
        name: track.info.author || 'Unknown Artist',
        iconURL: 'https://cdn.discordapp.com/emojis/1109033324021203006.webp?size=96',
      });

    // Resolve voice channel details
    let voiceChannelStr = 'Unknown Channel';
    let bitrateStr = 'N/A';
    if (client && player.voiceChannelId) {
      const channel = client.channels.cache.get(player.voiceChannelId) as any;
      if (channel) {
        voiceChannelStr = channel.name;
        if (channel.bitrate) {
          bitrateStr = `${channel.bitrate / 1000} kbps`;
        }
      }
    }

    // Add progress bar
    const currentPos = player.position || 0;
    const duration = track.info.duration || 0;
    embed.addFields({
      name: '⏱️ Progress',
      value: progressBar(currentPos, duration, 16),
      inline: false,
    });

    // Resolve custom active filter details
    const activeFilter = player.get<string | undefined>('activeFilter') || 'none';
    const filterLabels: Record<string, string> = {
      bassboost: 'Bassboost 🔊',
      nightcore: 'Nightcore ⚡',
      vaporwave: 'Vaporwave 🌸',
      none: 'None',
    };
    const activeFilterLabel = filterLabels[activeFilter] || 'None';

    const activeEQ = player.get<string | undefined>('activeEQ') || 'none';
    const eqLabels: Record<string, string> = {
      rock: 'Rock 🎸',
      pop: 'Pop 🎤',
      electronic: 'Electronic 🎧',
      classical: 'Classical 🎻',
      gaming: 'Gaming 🎮',
      none: 'Flat',
    };
    const activeEQLabel = eqLabels[activeEQ] || 'Flat';
    const activeSpeedRaw = player.get('activeSpeed');
    const activeSpeed = typeof activeSpeedRaw === 'number' ? activeSpeedRaw : 1.0;

    const requester = formatRequester(track.requester);
    const nodeName = player.node?.id || 'Primary Node';
    const ping = (player.node as any)?.ping ? `${(player.node as any).ping}ms` : 'N/A';

    embed.addFields(
      {
        name: '👤 Requester',
        value: requester,
        inline: true,
      },
      {
        name: '🔊 Volume / Loop',
        value: `Volume: **${player.volume}%**\nLoop: \`${player.repeatMode ? player.repeatMode.toUpperCase() : 'OFF'}\``,
        inline: true,
      },
      {
        name: '📡 Connection',
        value: `Channel: \`${voiceChannelStr}\`\nBitrate: \`${bitrateStr}\``,
        inline: true,
      },
      {
        name: '🎛️ Audio Effects',
        value: `Filter: \`${activeFilterLabel}\`\nEQ Presets: \`${activeEQLabel}\`\nSpeed: \`${activeSpeed}x\``,
        inline: true,
      },
      {
        name: '⚙️ Lavalink Node',
        value: `Node: \`${nodeName}\`\nPing: \`${ping}\``,
        inline: true,
      },
    );

    const thumbnail = getTrackThumbnail(track);
    if (thumbnail) {
      embed.setThumbnail(thumbnail);
    }

    embed.setFooter({
      text: `Phoenix Music • Queue: ${player.queue.tracks.length} songs • Source: ${track.info.sourceName?.toUpperCase() || 'HTTP'}`,
    });

    return embed;
  }

  /**
   * Returns the primary button control panel row for the Now Playing message.
   * All customIds are prefixed with `music:` for the interaction router.
   */
  static controlPanel(player: Player): ActionRowBuilder<ButtonBuilder>[] {
    const isPaused = player.paused;

    const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId('music:previous')
        .setLabel('⏮ Previous')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId('music:pause')
        .setLabel(isPaused ? '▶ Resume' : '⏸ Pause')
        .setStyle(isPaused ? ButtonStyle.Success : ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId('music:skip')
        .setLabel('⏭ Skip')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('music:stop').setLabel('⏹ Stop').setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId('music:disconnect')
        .setLabel('👋 Leave')
        .setStyle(ButtonStyle.Danger),
    );

    const loopMode = player.repeatMode || 'off';
    const loopLabel =
      loopMode === 'track'
        ? '🔂 Loop: Track'
        : loopMode === 'queue'
          ? '🔁 Loop: Queue'
          : '🔁 Loop: Off';

    const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId('music:shuffle')
        .setLabel('🔀 Shuffle')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId('music:loop')
        .setLabel(loopLabel)
        .setStyle(loopMode !== 'off' ? ButtonStyle.Success : ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId('music:volume_down')
        .setLabel('🔉 Vol-')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId('music:volume_up')
        .setLabel('🔊 Vol+')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId('music:queue')
        .setLabel('📋 Queue')
        .setStyle(ButtonStyle.Secondary),
    );

    return [row1, row2];
  }

  /**
   * Returns the select-menu rows for filter and EQ/speed control.
   */
  static controlMenus(player: Player): ActionRowBuilder<StringSelectMenuBuilder>[] {
    const activeFilter = player.get<string | undefined>('activeFilter') || 'none';
    const activeEQ = player.get<string | undefined>('activeEQ') || 'none';
    const activeSpeedRaw = player.get('activeSpeed');
    const activeSpeed = typeof activeSpeedRaw === 'number' ? activeSpeedRaw : 1.0;

    return [buildFilterMenu(activeFilter), buildEQSpeedMenu(activeEQ, activeSpeed)];
  }

  /**
   * Embed shown when a track fails to load.
   */
  static trackError(track: Track, errorMessage: string): EmbedBuilder {
    const cleanedMessage =
      errorMessage.length > 950 ? `${errorMessage.slice(0, 950)}...` : errorMessage;
    return createEmbed('danger')
      .setTitle('❌ Playback Error')
      .setDescription(`Failed to play [${track.info.title}](${track.info.uri})`)
      .addFields({
        name: 'Reason',
        value: `\`\`\`${cleanedMessage}\`\`\``,
      })
      .setThumbnail(getTrackThumbnail(track) || null);
  }

  /**
   * Embed shown when a track gets stuck in the buffer.
   */
  static trackStuck(track: Track): EmbedBuilder {
    return createEmbed('warning')
      .setTitle('⚠️ Audio Buffer Stuck')
      .setDescription(
        `The track [${track.info.title}](${track.info.uri}) got stuck while streaming. Skipping to next...`,
      );
  }

  /**
   * Embed shown when the queue ends.
   */
  static queueEnd(): EmbedBuilder {
    return createEmbed('dark')
      .setTitle('📭 Queue Empty')
      .setDescription(
        'The queue has ended. Add more songs using `/play` or I will disconnect shortly!',
      );
  }
}
