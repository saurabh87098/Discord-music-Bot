import type { SlashCommand } from '@bot-types/Command.js';
import { TOKENS } from '@container/Container.js';
import type { MusicService } from '@music/MusicService.js';
import { successEmbed, warnEmbed, errorEmbed } from '@utils/embed.js';
import { SlashCommandBuilder, type GuildMember } from 'discord.js';

export const command: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('move')
    .setDescription('Move a track to a different position in the queue')
    .addIntegerOption((opt) =>
      opt
        .setName('from')
        .setDescription('The current 1-indexed position of the track')
        .setMinValue(1)
        .setRequired(true),
    )
    .addIntegerOption((opt) =>
      opt
        .setName('to')
        .setDescription('The new 1-indexed position for the track')
        .setMinValue(1)
        .setRequired(true),
    ),

  meta: {
    category: 'music',
    guildOnly: true,
    cooldown: 2,
  },

  async execute(interaction, container) {
    const member = interaction.member as GuildMember;
    const voiceChannel = member.voice.channel;

    if (!voiceChannel) {
      await interaction.reply({
        embeds: [
          warnEmbed('Voice Channel Required', 'You must join a voice channel to use this command.'),
        ],
        ephemeral: true,
      });
      return;
    }

    const musicService = container.resolve<MusicService>(TOKENS.MusicService);
    const player = musicService.getPlayerOrNull(interaction.guildId!);

    if (!player) {
      await interaction.reply({
        embeds: [
          warnEmbed('No Active Player', 'I am not active in any voice channel in this server.'),
        ],
        ephemeral: true,
      });
      return;
    }

    if (player.voiceChannelId !== voiceChannel.id) {
      await interaction.reply({
        embeds: [
          warnEmbed(
            'Voice Channel Mismatch',
            `You must be in <#${player.voiceChannelId}> to modify the queue.`,
          ),
        ],
        ephemeral: true,
      });
      return;
    }

    const from = interaction.options.getInteger('from', true);
    const to = interaction.options.getInteger('to', true);
    const tracks = player.queue.tracks;

    if (tracks.length < 2) {
      await interaction.reply({
        embeds: [
          warnEmbed(
            'Queue Too Small',
            'There must be at least 2 tracks in the queue to move items.',
          ),
        ],
        ephemeral: true,
      });
      return;
    }

    if (from > tracks.length || to > tracks.length) {
      await interaction.reply({
        embeds: [
          errorEmbed('Invalid Position', `Both positions must be within 1 and ${tracks.length}.`),
        ],
        ephemeral: true,
      });
      return;
    }

    if (from === to) {
      await interaction.reply({
        embeds: [warnEmbed('Same Position', 'The track is already at that position.')],
        ephemeral: true,
      });
      return;
    }

    const moved = await musicService.moveTrack(interaction.guildId!, from, to);

    await interaction.reply({
      embeds: [
        successEmbed(
          'Track Moved',
          `Moved **[${moved.info.title}](${moved.info.uri})** from **#${from}** to **#${to}** in the queue.`,
        ),
      ],
    });
  },
};
