import { makeError, SlashCommandBuilder, type GuildMember } from 'discord.js';

import type { SlashCommand } from '@bot-types/Command.js';
import { TOKENS } from '@container/Container.js';
import type { MusicService } from '@music/MusicService.js';
import { successEmbed, warnEmbed } from '@utils/embed.js';
import { threadCpuUsage } from 'process';

export const command: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('autoplay')
    .setDescription('Toggles automatic loading of recommended songs when queue ends'),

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
            `You must be in <#${player.voiceChannelId}> to toggle autoplay.`,
          ),
        ],
        ephemeral: true,
      });
      return;
    }

    const nextState = await musicService.toggleAutoplay(interaction.guildId!);

    await interaction.reply({
      embeds: [
        successEmbed(
          'Autoplay Toggled',
          `Autoplay has been **${nextState ? 'ENABLED' : 'DISABLED'}**. Related songs will ${
            nextState ? 'now' : 'no longer'
          } load when the queue ends.`,
        ),
      ],
    });
  },
};
