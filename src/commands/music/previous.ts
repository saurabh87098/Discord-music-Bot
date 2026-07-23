import type { SlashCommand } from '@bot-types/Command.js';
import { TOKENS } from '@container/Container.js';
import type { MusicService } from '@music/MusicService.js';
import { successEmbed, warnEmbed } from '@utils/embed.js';
import { SlashCommandBuilder, type GuildMember } from 'discord.js';

export const command: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('previous')
    .setDescription('Play the previously played track'),

  meta: {
    category: 'music',
    guildOnly: true,
    cooldown: 3,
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
        embeds: [warnEmbed('No Active Player', 'There is no music bot active in this server.')],
        ephemeral: true,
      });
      return;
    }

    if (player.voiceChannelId !== voiceChannel.id) {
      await interaction.reply({
        embeds: [
          warnEmbed(
            'Voice Channel Mismatch',
            `You must be in <#${player.voiceChannelId}> to play the previous track.`,
          ),
        ],
        ephemeral: true,
      });
      return;
    }

    if (player.queue.previous.length === 0) {
      await interaction.reply({
        embeds: [warnEmbed('No History', 'There are no previous tracks in history to play.')],
        ephemeral: true,
      });
      return;
    }

    const previousTrack = player.queue.previous[0]!;
    await musicService.back(interaction.guildId!);

    await interaction.reply({
      embeds: [
        successEmbed(
          'Playing Previous Track',
          `Now playing: **[${previousTrack.info.title}](${previousTrack.info.uri})**`,
        ),
      ],
    });
  },
};
