import type { SlashCommand } from '@bot-types/Command.js';
import { TOKENS } from '@container/Container.js';
import { type MusicService } from '@music/MusicService.js';
import { type LyricsService } from '@services/LyricsService.js';
import { warnEmbed, createEmbed } from '@utils/embed.js';
import {
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
} from 'discord.js';

import { safeDeferReply } from '@utils/DiscordValidation.js';

export const command: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('lyrics')
    .setDescription('Look up lyrics for the current track or search for a song')
    .addStringOption((opt) =>
      opt.setName('query').setDescription('The song title to search for').setRequired(false),
    ),

  meta: {
    category: 'music',
    cooldown: 5,
  },

  async execute(interaction: ChatInputCommandInteraction, container): Promise<void> {
    await safeDeferReply(interaction);

    const lyricsService = container.resolve<LyricsService>(TOKENS.LyricsService);
    const musicService = container.resolve<MusicService>(TOKENS.MusicService);

    const query = interaction.options.getString('query');
    let lyricsData = null;

    if (query) {
      lyricsData = await lyricsService.searchLyrics(query);
    } else {
      const player = musicService.getPlayerOrNull(interaction.guildId ?? '');
      if (!player?.queue.current) {
        await interaction.editReply({
          embeds: [
            warnEmbed(
              'No Track Active',
              'There is no music playing right now. Please supply a `/lyrics query` option instead.',
            ),
          ],
        });
        return;
      }

      const track = player.queue.current;
      lyricsData = await lyricsService.getLyricsForTrack(
        track.info.title,
        track.info.author || 'Unknown',
        track.info.duration,
      );
    }

    if (!lyricsData) {
      await interaction.editReply({
        embeds: [
          warnEmbed(
            'Lyrics Not Found',
            `Could not resolve lyrics for **${query || 'the currently playing track'}**.`,
          ),
        ],
      });
      return;
    }

    const lyricsText = lyricsData.lyrics;
    const maxPageSize = 1500;
    const pages: string[] = [];

    for (let i = 0; i < lyricsText.length; i += maxPageSize) {
      pages.push(lyricsText.substring(i, i + maxPageSize));
    }

    let currentPage = 1;
    const totalPages = pages.length;

    const buildEmbed = (page: number) => {
      const embed = createEmbed('music')
        .setTitle(`📝 Lyrics: ${lyricsData.title}`)
        .setAuthor({ name: lyricsData.artist })
        .setDescription(pages[page - 1] || 'Empty')
        .setFooter({ text: `Page ${page} of ${totalPages} | Source: LRCLib` });

      if (lyricsData.album) {
        embed.addFields({ name: '💿 Album', value: lyricsData.album, inline: true });
      }
      return embed;
    };

    const buildButtons = (page: number) => {
      return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId('lyrics-prev')
          .setLabel('◀ Previous')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(page === 1),
        new ButtonBuilder()
          .setCustomId('lyrics-next')
          .setLabel('Next ▶')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(page === totalPages),
      );
    };

    const response = await interaction.editReply({
      embeds: [buildEmbed(currentPage)],
      components: totalPages > 1 ? [buildButtons(currentPage)] : [],
    });

    if (totalPages <= 1) return;

    const collector = response.createMessageComponentCollector({
      componentType: ComponentType.Button,
      time: 120_000,
    });

    collector.on('collect', async (collected) => {
      if (collected.user.id !== interaction.user.id) {
        await collected.reply({
          content: '⚠️ Only the user who ran the command can navigate pages.',
          ephemeral: true,
        });
        return;
      }

      if (collected.customId === 'lyrics-prev') {
        if (currentPage > 1) currentPage--;
      } else if (collected.customId === 'lyrics-next') {
        if (currentPage < totalPages) currentPage++;
      }

      await collected.update({
        embeds: [buildEmbed(currentPage)],
        components: [buildButtons(currentPage)],
      });
    });

    collector.on('end', async () => {
      const disabledRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId('lyrics-prev-dis')
          .setLabel('◀ Previous')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(true),
        new ButtonBuilder()
          .setCustomId('lyrics-next-dis')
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
