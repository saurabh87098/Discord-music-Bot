import type { SlashCommand } from '@bot-types/Command.js';
import { TOKENS } from '@container/Container.js';
import type { MusicService } from '@music/MusicService.js';
import { parsePosition, formatMs } from '@music/utils/TrackUtils.js';
import { successEmbed, warnEmbed, errorEmbed } from '@utils/embed.js';
import { SlashCommandBuilder, type GuildMember } from 'discord.js';

export const command: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('seek')
    .setDescription('Seek to a specific time position in the song')
    .addStringOption((opt) =>
      opt
        .setName('time')
        .setDescription('Time position (e.g. 1:30, 90 for 90 seconds)')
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

    if (!player?.queue.current) {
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
            `You must be in <#${player.voiceChannelId}> to seek.`,
          ),
        ],
        ephemeral: true,
      });
      return;
    }

    const timeStr = interaction.options.getString('time', true);
    const ms = parsePosition(timeStr);

    if (ms === null) {
      await interaction.reply({
        embeds: [
          errorEmbed(
            'Invalid Format',
            'Invalid time format. Please use **mm:ss** (e.g. `1:30`) or raw seconds (e.g. `90`).',
          ),
        ],
        ephemeral: true,
      });
      return;
    }

    const currentTrack = player.queue.current;
    if (ms > currentTrack.info.duration) {
      await interaction.reply({
        embeds: [
          errorEmbed(
            'Time Out of Bounds',
            `Position **${formatMs(ms)}** exceeds the track duration of **${formatMs(currentTrack.info.duration)}**.`,
          ),
        ],
        ephemeral: true,
      });
      return;
    }

    await musicService.seek(interaction.guildId!, ms);

    await interaction.reply({
      embeds: [successEmbed('Seek Successful', `Jumped to **${formatMs(ms)}** in the song.`)],
    });
  },
};
