import type { SlashCommand } from '@bot-types/Command.js';
import { TOKENS } from '@container/Container.js';
import type { MusicService } from '@music/MusicService.js';
import { successEmbed, warnEmbed } from '@utils/embed.js';
import { SlashCommandBuilder, type GuildMember } from 'discord.js';

export const command: SlashCommand = {
  data: new SlashCommandBuilder().setName('resume').setDescription('Resume paused music playback'),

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

    if (!player || (!player.playing && !player.paused)) {
      await interaction.reply({
        embeds: [
          warnEmbed('No Music Playing', 'There is no music currently playing in this server.'),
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
            `You must be in <#${player.voiceChannelId}> to resume the music.`,
          ),
        ],
        ephemeral: true,
      });
      return;
    }

    await musicService.resume(interaction.guildId!);
    await interaction.reply({
      embeds: [successEmbed('Playback Resumed', 'Resumed music playback.')],
    });
  },
};
