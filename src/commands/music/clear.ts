import type { SlashCommand } from '@bot-types/Command.js';
import { TOKENS } from '@container/Container.js';
import type { MusicService } from '@music/MusicService.js';
import { successEmbed, warnEmbed } from '@utils/embed.js';
import { SlashCommandBuilder, type GuildMember } from 'discord.js';

export const command: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('clear')
    .setDescription('Clear all tracks from the server queue'),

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
            `You must be in <#${player.voiceChannelId}> to clear the queue.`,
          ),
        ],
        ephemeral: true,
      });
      return;
    }

    if (player.queue.tracks.length === 0) {
      await interaction.reply({
        embeds: [warnEmbed('Queue is Empty', 'The queue is already empty.')],
        ephemeral: true,
      });
      return;
    }

    const trackCount = player.queue.tracks.length;
    await musicService.clearQueue(interaction.guildId!);

    await interaction.reply({
      embeds: [
        successEmbed(
          'Queue Cleared',
          `Successfully removed **${trackCount}** track(s) from the queue.`,
        ),
      ],
    });
  },
};
