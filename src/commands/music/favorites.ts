import type { SlashCommand } from '@bot-types/Command.js';
import { TOKENS } from '@container/Container.js';
import { type MusicService } from '@music/MusicService.js';
import type { PrismaClient } from '@prisma/client';
import { warnEmbed, successEmbed, infoEmbed, createEmbed } from '@utils/embed.js';
import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';

export const command: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('favorite')
    .setDescription('Manage your personal favorite music tracks')
    .addSubcommand((sub) =>
      sub.setName('add').setDescription('Save the currently playing song to your favorites'),
    )
    .addSubcommand((sub) =>
      sub
        .setName('remove')
        .setDescription('Remove a song from your favorites')
        .addIntegerOption((opt) =>
          opt
            .setName('index')
            .setDescription('The 1-indexed track number on your favorites list')
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) => sub.setName('list').setDescription('List all your favorite tracks'))
    .addSubcommand((sub) =>
      sub.setName('play').setDescription('Play all your favorite tracks in the channel'),
    )
    .addSubcommand((sub) =>
      sub.setName('export').setDescription('Export your favorites list as JSON'),
    )
    .addSubcommand((sub) =>
      sub
        .setName('import')
        .setDescription('Import a list of favorites from exported JSON')
        .addStringOption((opt) =>
          opt.setName('json').setDescription('Paste the JSON payload').setRequired(true),
        ),
    ),

  meta: {
    category: 'music',
    cooldown: 3,
  },

  async execute(interaction: ChatInputCommandInteraction, container): Promise<void> {
    await interaction.deferReply({ ephemeral: true });

    const prisma = container.resolve<PrismaClient>(TOKENS.PrismaClient);
    const musicService = container.resolve<MusicService>(TOKENS.MusicService);
    const sub = interaction.options.getSubcommand();
    const userId = interaction.user.id;

    if (sub === 'add') {
      const player = musicService.getPlayerOrNull(interaction.guildId ?? '');
      const track = player?.queue.current;

      if (!track) {
        await interaction.editReply({
          embeds: [
            warnEmbed(
              'No Track Playing',
              'There is no music playing right now to add to favorites.',
            ),
          ],
        });
        return;
      }

      // Check if already favorited
      const existing = await prisma.userFavorite.findFirst({
        where: { userId, query: track.info.uri },
      });

      if (existing) {
        await interaction.editReply({
          embeds: [
            warnEmbed(
              'Already Favorited',
              `[${track.info.title}](${track.info.uri}) is already in your favorites.`,
            ),
          ],
        });
        return;
      }

      await prisma.userFavorite.create({
        data: {
          userId,
          type: 'track',
          query: track.info.uri || track.info.identifier,
          title: track.info.title,
          author: track.info.author,
          duration: track.info.duration,
          artworkUrl: track.info.artworkUrl,
        },
      });

      await interaction.editReply({
        embeds: [
          successEmbed(
            '❤️ Added to Favorites',
            `Added **[${track.info.title}](${track.info.uri})** to your favorites list.`,
          ),
        ],
      });
      return;
    }

    if (sub === 'remove') {
      const index = interaction.options.getInteger('index', true);
      const list = await prisma.userFavorite.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
      });

      const target = list[index - 1];
      if (!target) {
        await interaction.editReply({
          embeds: [
            warnEmbed('Invalid Index', `No favorite song exists at position **#${index}**.`),
          ],
        });
        return;
      }

      await prisma.userFavorite.delete({
        where: { id: target.id },
      });

      await interaction.editReply({
        embeds: [
          successEmbed(
            '❤️ Removed Favorite',
            `Removed **${target.title}** from your favorites list.`,
          ),
        ],
      });
      return;
    }

    if (sub === 'list') {
      const list = await prisma.userFavorite.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
      });

      if (list.length === 0) {
        await interaction.editReply({
          embeds: [
            infoEmbed(
              'Favorites Empty',
              'You have no saved favorites yet! Use `/favorite add` while playing a track.',
            ),
          ],
        });
        return;
      }

      const desc = list
        .map(
          (f, idx) => `\`${idx + 1}.\` **[${f.title}](${f.query})** — \`${f.author || 'Unknown'}\``,
        )
        .join('\n');

      const embed = createEmbed('music').setTitle('❤️ Your Favorite Tracks').setDescription(desc);

      await interaction.editReply({ embeds: [embed] });
      return;
    }

    if (sub === 'play') {
      const list = await prisma.userFavorite.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
      });

      if (list.length === 0) {
        await interaction.editReply({
          embeds: [warnEmbed('Favorites Empty', 'You have no saved favorites to play.')],
        });
        return;
      }

      const member = interaction.member as any;
      const voiceChannel = member?.voice?.channel;
      if (!voiceChannel) {
        await interaction.editReply({
          embeds: [
            warnEmbed('Voice Channel Required', 'You must be in a voice channel to play music.'),
          ],
        });
        return;
      }

      // Convert stored favorites back to unresolved tracks for player ingestion
      const unresolvedTracks = list.map((f) => ({
        encoded: null,
        info: {
          title: f.title,
          author: f.author || 'Unknown',
          uri: f.query,
          duration: f.duration || 0,
          identifier: '',
          sourceName: 'youtube',
          artworkUrl: f.artworkUrl,
        },
        requester: interaction.user,
      }));

      await musicService.playTracks(interaction, unresolvedTracks as any);

      await interaction.editReply({
        embeds: [
          successEmbed(
            '⚡ Playback Started',
            `Loaded **${list.length}** favorite songs into the queue.`,
          ),
        ],
      });
      return;
    }

    if (sub === 'export') {
      const list = await prisma.userFavorite.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
      });

      const payload = JSON.stringify(
        list.map((f) => ({
          title: f.title,
          author: f.author,
          query: f.query,
          duration: f.duration,
          artworkUrl: f.artworkUrl,
        })),
        null,
        2,
      );

      await interaction.editReply({
        content: 'Save this JSON code to import it later!',
        embeds: [
          createEmbed('music')
            .setTitle('📤 Exported Favorites')
            .setDescription(`\`\`\`json\n${payload.substring(0, 3900)}\n\`\`\``),
        ],
      });
      return;
    }

    if (sub === 'import') {
      const json = interaction.options.getString('json', true);
      try {
        const parsed = JSON.parse(json);
        if (!Array.isArray(parsed)) {
          throw new Error('JSON is not an array.');
        }

        const inserted = await prisma.userFavorite.createMany({
          data: parsed.map((item: any) => ({
            userId,
            type: 'track',
            query: item.query,
            title: item.title,
            author: item.author || 'Unknown',
            duration: item.duration || 0,
            artworkUrl: item.artworkUrl,
          })),
        });

        await interaction.editReply({
          embeds: [
            successEmbed(
              '📥 Import Complete',
              `Successfully imported **${inserted.count}** tracks into your favorites.`,
            ),
          ],
        });
      } catch (err: any) {
        await interaction.editReply({
          embeds: [
            warnEmbed(
              'Import Failed',
              `Failed to parse favorites JSON. Details: \`${err.message}\``,
            ),
          ],
        });
      }
      return;
    }
  },
};
