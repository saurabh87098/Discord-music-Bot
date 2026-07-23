import type { SlashCommand } from '@bot-types/Command.js';
import { TOKENS } from '@container/Container.js';
import { type MusicService } from '@music/MusicService.js';
import { warnEmbed, successEmbed } from '@utils/embed.js';
import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';

export const command: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('filters')
    .setDescription('Apply premium audio filters and EQ presets to the player')
    .addStringOption((opt) =>
      opt
        .setName('effect')
        .setDescription('Choose the audio filter to apply')
        .setRequired(true)
        .addChoices(
          { name: '🔊 Bassboost', value: 'bassboost' },
          { name: '⚡ Nightcore', value: 'nightcore' },
          { name: '🌸 Vaporwave', value: 'vaporwave' },
          { name: '❌ Reset Filters', value: 'none' },
        ),
    ),

  meta: {
    category: 'music',
    cooldown: 5,
  },

  async execute(interaction: ChatInputCommandInteraction, container): Promise<void> {
    await interaction.deferReply();

    const musicService = container.resolve<MusicService>(TOKENS.MusicService);
    const effect = interaction.options.getString('effect', true) as
      | 'bassboost'
      | 'nightcore'
      | 'vaporwave'
      | 'none';

    // Verify member voice state
    const member = interaction.member as any;
    const voiceChannel = member?.voice?.channel;
    if (!voiceChannel) {
      await interaction.editReply({
        embeds: [
          warnEmbed(
            'Voice Channel Required',
            'You must be in a voice channel to configure filters.',
          ),
        ],
      });
      return;
    }

    const player = musicService.getPlayerOrNull(interaction.guildId ?? '');
    if (!player) {
      await interaction.editReply({
        embeds: [warnEmbed('No Active Player', 'There is no music playing right now.')],
      });
      return;
    }

    if (player.voiceChannelId && voiceChannel.id !== player.voiceChannelId) {
      await interaction.editReply({
        embeds: [
          warnEmbed(
            'Wrong Voice Channel',
            'You must be in the same voice channel as the bot to apply filters.',
          ),
        ],
      });
      return;
    }

    await musicService.setFilter(interaction.guildId ?? '', effect);

    const effectLabels: Record<string, string> = {
      bassboost: 'Bassboost 🔊',
      nightcore: 'Nightcore ⚡',
      vaporwave: 'Vaporwave 🌸',
      none: 'Cleared (Reset) ❌',
    };

    await interaction.editReply({
      embeds: [
        successEmbed(
          'Audio Filter Applied',
          `Successfully applied the **${effectLabels[effect]}** filter effect to the current stream.`,
        ),
      ],
    });
  },
};
