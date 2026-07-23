import type { SlashCommand } from '@bot-types/Command.js';
import { TOKENS } from '@container/Container.js';
import type { MusicService } from '@music/MusicService.js';
import { successEmbed, warnEmbed } from '@utils/embed.js';
import { SlashCommandBuilder, type GuildMember } from 'discord.js';

export const command: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('loop')
    .setDescription('Toggles repeat/loop mode')
    .addStringOption((opt) =>
      opt
        .setName('mode')
        .setDescription('Loop mode')
        .addChoices(
          { name: 'Track (Repeat Song)', value: 'track' },
          { name: 'Queue (Repeat All)', value: 'queue' },
          { name: 'Off (No Loop)', value: 'off' },
        )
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
            `You must be in <#${player.voiceChannelId}> to change loop settings.`,
          ),
        ],
        ephemeral: true,
      });
      return;
    }

    const mode = interaction.options.getString('mode', true) as 'track' | 'queue' | 'off';
    await musicService.toggleLoop(interaction.guildId!, mode);

    let displayMode = 'Off';
    if (mode === 'track') displayMode = '🔂 Repeat Track';
    if (mode === 'queue') displayMode = '🔁 Repeat Queue';

    await interaction.reply({
      embeds: [successEmbed('Loop Mode Updated', `Set loop mode to **${displayMode}**.`)],
    });
  },
};
