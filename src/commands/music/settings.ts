import type { SlashCommand } from '@bot-types/Command.js';
import { TOKENS } from '@container/Container.js';
import { type MusicService } from '@music/MusicService.js';
import type { PrismaClient } from '@prisma/client';
import { warnEmbed, successEmbed, createEmbed } from '@utils/embed.js';
import {
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  PermissionFlagsBits,
} from 'discord.js';

export const command: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('settings')
    .setDescription('Configure music bot server preferences')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addIntegerOption((opt) =>
      opt
        .setName('volume')
        .setDescription('Set the default playback volume (0-150)')
        .setMinValue(0)
        .setMaxValue(150)
        .setRequired(false),
    )
    .addBooleanOption((opt) =>
      opt
        .setName('autoplay')
        .setDescription('Enable auto-playback of recommended tracks when queue ends')
        .setRequired(false),
    )
    .addStringOption((opt) =>
      opt
        .setName('source')
        .setDescription('Choose default music search source')
        .setRequired(false)
        .addChoices(
          { name: 'YouTube', value: 'youtube' },
          { name: 'YouTube Music', value: 'youtube_music' },
          { name: 'SoundCloud', value: 'soundcloud' },
          { name: 'Spotify', value: 'spotify' },
        ),
    )
    .addBooleanOption((opt) =>
      opt
        .setName('reconnect')
        .setDescription('Automatically reconnect when disconnected from voice')
        .setRequired(false),
    )
    .addStringOption((opt) =>
      opt
        .setName('eq')
        .setDescription('Choose default equalizer preset')
        .setRequired(false)
        .addChoices(
          { name: 'Flat 🎚️', value: 'flat' },
          { name: 'Pop 🌸', value: 'pop' },
          { name: 'Rock 🎸', value: 'rock' },
          { name: 'EDM 🎧', value: 'edm' },
          { name: 'Jazz 🎺', value: 'jazz' },
          { name: 'Classical 🎻', value: 'classical' },
          { name: 'Vocal Boost 🎤', value: 'vocalboost' },
          { name: 'Podcast 🎙️', value: 'podcast' },
        ),
    ),

  meta: {
    category: 'music',
    cooldown: 5,
  },

  async execute(interaction: ChatInputCommandInteraction, container): Promise<void> {
    await interaction.deferReply();

    const prisma = container.resolve<PrismaClient>(TOKENS.PrismaClient);
    const musicService = container.resolve<MusicService>(TOKENS.MusicService);
    const guildId = interaction.guildId!;

    const volume = interaction.options.getInteger('volume');
    const autoplay = interaction.options.getBoolean('autoplay');
    const source = interaction.options.getString('source');
    const reconnect = interaction.options.getBoolean('reconnect');
    const eq = interaction.options.getString('eq');

    // Fetch existing settings
    let settings = await prisma.guildSettings.findUnique({
      where: { guildId },
    });

    if (!settings) {
      settings = await prisma.guildSettings.create({
        data: { guildId },
      });
    }

    // Prepare updates
    const updates: any = {};
    if (volume !== null) updates.defaultVolume = volume;
    if (autoplay !== null) updates.defaultAutoplay = autoplay;
    if (source !== null) updates.preferredSource = source;
    if (reconnect !== null) updates.autoReconnect = reconnect;
    if (eq !== null) updates.preferredEQ = eq;

    const updated = await prisma.guildSettings.update({
      where: { guildId },
      data: updates,
    });

    // Apply live updates if player is active
    const player = musicService.getPlayerOrNull(guildId);
    if (player) {
      if (volume !== null) {
        await musicService.setVolume(guildId, volume);
      }
      if (eq !== null) {
        await musicService.setEQ(guildId, eq as any);
      }
    }

    const embed = createEmbed('music')
      .setTitle('⚙️ Guild Settings Updated')
      .setDescription('Successfully updated configuration preferences for this guild.')
      .addFields(
        {
          name: '🔊 Default Volume',
          value: `\`${updated.defaultVolume}%\``,
          inline: true,
        },
        {
          name: '📡 Autoplay Recommendations',
          value: `\`${updated.defaultAutoplay ? 'ENABLED' : 'DISABLED'}\``,
          inline: true,
        },
        {
          name: '🎵 Preferred Source',
          value: `\`${updated.preferredSource.toUpperCase()}\``,
          inline: true,
        },
        {
          name: '🔄 Auto Reconnect',
          value: `\`${updated.autoReconnect ? 'ENABLED' : 'DISABLED'}\``,
          inline: true,
        },
        {
          name: '🎚️ Preferred Equalizer',
          value: `\`${updated.preferredEQ ? updated.preferredEQ.toUpperCase() : 'NONE'}\``,
          inline: true,
        },
      );

    await interaction.editReply({ embeds: [embed] });
  },
};
