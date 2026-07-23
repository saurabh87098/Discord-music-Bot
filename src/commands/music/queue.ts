import type { SlashCommand } from '@bot-types/Command.js';
import { TOKENS } from '@container/Container.js';
import type { MusicService } from '@music/MusicService.js';
import { formatMs, truncate } from '@music/utils/TrackUtils.js';
import { createEmbed, warnEmbed } from '@utils/embed.js';
import {
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  type EmbedBuilder,
} from 'discord.js';

const TRACKS_PER_PAGE = 10;

export const command: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('queue')
    .setDescription('View the current server music queue')
    .addIntegerOption((opt) =>
      opt
        .setName('page')
        .setDescription('The queue page number to view')
        .setMinValue(1)
        .setRequired(false),
    ),

  meta: {
    category: 'music',
    guildOnly: true,
    cooldown: 3,
  },

  async execute(interaction, container) {
    const musicService = container.resolve<MusicService>(TOKENS.MusicService);
    const player = musicService.getPlayerOrNull(interaction.guildId!);

    if (!player?.queue.current) {
      await interaction.reply({
        embeds: [warnEmbed('Queue is Empty', 'There is no music playing right now.')],
        ephemeral: true,
      });
      return;
    }

    const currentTrack = player.queue.current;
    const tracks = player.queue.tracks;

    if (tracks.length === 0) {
      // Just nowplaying info since queue is empty
      const embed = createEmbed('music')
        .setTitle('🎵 Current Queue')
        .setDescription(
          `**Now Playing:**\n[${currentTrack.info.title}](${currentTrack.info.uri}) — \`${formatMs(currentTrack.info.duration)}\`\n\n*Queue is empty*`,
        );
      await interaction.reply({ embeds: [embed] });
      return;
    }

    const totalPages = Math.ceil(tracks.length / TRACKS_PER_PAGE);
    let currentPage = interaction.options.getInteger('page') ?? 1;

    if (currentPage > totalPages) {
      currentPage = totalPages;
    }

    // Embed build helper
    const buildQueueEmbed = (page: number): EmbedBuilder => {
      const startIndex = (page - 1) * TRACKS_PER_PAGE;
      const pageTracks = tracks.slice(startIndex, startIndex + TRACKS_PER_PAGE);

      const list = pageTracks
        .map((t, idx) => {
          const queueIndex = startIndex + idx + 1;
          return `\`${queueIndex}.\` [${truncate(t.info.title, 55)}](${t.info.uri}) — \`${formatMs(t.info.duration || 0)}\``;
        })
        .join('\n');

      const totalDuration = tracks.reduce((acc, t) => acc + (t.info.duration || 0), 0);

      return createEmbed('music')
        .setTitle('🎵 Server Queue')
        .setDescription(
          `**Now Playing:**\n[${currentTrack.info.title}](${currentTrack.info.uri}) — \`${formatMs(currentTrack.info.duration)}\`\n\n` +
            `**Up Next:**\n${list}`,
        )
        .addFields(
          {
            name: '📊 Queue Stats',
            value: `Total Tracks: **${tracks.length}**\nTotal Duration: **${formatMs(totalDuration)}**`,
            inline: true,
          },
          {
            name: '⏱️ Estimated Finish',
            value: `Remaining: **${formatMs(musicService.getQueueStats(player.guildId).totalDurationRemaining)}**\nEnds: <t:${Math.floor((Date.now() + musicService.getQueueStats(player.guildId).totalDurationRemaining) / 1000)}:R>`,
            inline: true,
          },
          {
            name: '🔄 Loop Mode',
            value: `\`${player.repeatMode ? player.repeatMode.toUpperCase() : 'OFF'}\``,
            inline: true,
          },
        )
        .setFooter({ text: `Page ${page} of ${totalPages}` });
    };

    // Buttons build helper
    const buildButtons = (page: number) => {
      const prevButton = new ButtonBuilder()
        .setCustomId('queue-prev')
        .setLabel('◀ Previous')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(page === 1);

      const nextButton = new ButtonBuilder()
        .setCustomId('queue-next')
        .setLabel('Next ▶')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(page === totalPages);

      return new ActionRowBuilder<ButtonBuilder>().addComponents(prevButton, nextButton);
    };

    const initialEmbed = buildQueueEmbed(currentPage);
    const initialButtons = buildButtons(currentPage);

    const response = await interaction.reply({
      embeds: [initialEmbed],
      components: [initialButtons],
      fetchReply: true,
    });

    const collector = response.createMessageComponentCollector({
      componentType: ComponentType.Button,
      time: 60_000,
    });

    collector.on('collect', async (collected) => {
      if (collected.user.id !== interaction.user.id) {
        await collected.reply({
          content: '⚠️ Only the user who ran the command can navigate pages.',
          ephemeral: true,
        });
        return;
      }

      if (collected.customId === 'queue-prev') {
        if (currentPage > 1) currentPage--;
      } else if (collected.customId === 'queue-next') {
        if (currentPage < totalPages) currentPage++;
      }

      await collected.update({
        embeds: [buildQueueEmbed(currentPage)],
        components: [buildButtons(currentPage)],
      });
    });

    collector.on('end', async () => {
      // Disable buttons on timeout
      const disabledRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId('queue-prev-dis')
          .setLabel('◀ Previous')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(true),
        new ButtonBuilder()
          .setCustomId('queue-next-dis')
          .setLabel('Next ▶')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(true),
      );

      await interaction
        .editReply({
          components: [disabledRow],
        })
        .catch(() => {});
    });
  },
};
