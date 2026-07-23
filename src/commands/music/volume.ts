import type { SlashCommand } from '@bot-types/Command.js';
import { TOKENS } from '@container/Container.js';
import type { MusicService } from '@music/MusicService.js';
import { volumeBar } from '@music/utils/TrackUtils.js';
import { successEmbed, warnEmbed } from '@utils/embed.js';
import { SlashCommandBuilder, type GuildMember } from 'discord.js';

export const command: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('volume')
    .setDescription('View or change player volume')
    .addIntegerOption((opt) =>
      opt
        .setName('level')
        .setDescription('Volume level (0-100)')
        .setMinValue(0)
        .setMaxValue(100)
        .setRequired(false),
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

    const level = interaction.options.getInteger('level');

    if (level === null) {
      // Just view volume
      await interaction.reply({
        embeds: [successEmbed('Current Volume', `${volumeBar(player.volume)}`)],
      });
      return;
    }

    if (player.voiceChannelId !== voiceChannel.id) {
      await interaction.reply({
        embeds: [
          warnEmbed(
            'Voice Channel Mismatch',
            `You must be in <#${player.voiceChannelId}> to adjust the volume.`,
          ),
        ],
        ephemeral: true,
      });
      return;
    }

    await musicService.setVolume(interaction.guildId!, level);

    await interaction.reply({
      embeds: [
        successEmbed('Volume Adjusted', `Volume set to **${level}%**\n\n${volumeBar(level)}`),
      ],
    });
  },
};
