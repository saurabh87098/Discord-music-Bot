import type { SlashCommand } from '@bot-types/Command.js';
import { TOKENS } from '@container/Container.js';
import type { MusicService } from '@music/MusicService.js';
import { successEmbed, warnEmbed, errorEmbed } from '@utils/embed.js';
import { SlashCommandBuilder, type GuildMember } from 'discord.js';

export const command: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('jump')
    .setDescription('Jump directly to a specific track in the queue, skipping tracks before it')
    .addIntegerOption((opt) =>
      opt
        .setName('position')
        .setDescription('The 1-indexed position of the track to jump to')
        .setMinValue(1)
        .setRequired(true),
    ),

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
            `You must be in <#${player.voiceChannelId}> to jump inside the queue.`,
          ),
        ],
        ephemeral: true,
      });
      return;
    }

    const position = interaction.options.getInteger('position', true);
    const tracks = player.queue.tracks;

    if (tracks.length === 0) {
      await interaction.reply({
        embeds: [warnEmbed('Queue is Empty', 'There are no tracks in the queue to jump to.')],
        ephemeral: true,
      });
      return;
    }

    if (position > tracks.length) {
      await interaction.reply({
        embeds: [
          errorEmbed(
            'Invalid Position',
            `The position **${position}** is out of bounds. The queue only has **${tracks.length}** track(s).`,
          ),
        ],
        ephemeral: true,
      });
      return;
    }

    const targetTrack = await musicService.jumpTo(interaction.guildId!, position);

    await interaction.reply({
      embeds: [
        successEmbed(
          'Jumped Forward',
          `Skipped ahead to **[${targetTrack.info.title}](${targetTrack.info.uri})** (skipped **${position - 1}** tracks).`,
        ),
      ],
    });
  },
};
