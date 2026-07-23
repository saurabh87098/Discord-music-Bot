import type { SlashCommand } from '@bot-types/Command.js';
import { createEmbed } from '@utils/embed.js';
import { SlashCommandBuilder } from 'discord.js';

export const command: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('ping')
    .setDescription('Check Phoenix bot latency and API response time'),

  meta: {
    category: 'utility',
    cooldown: 5,
  },

  async execute(interaction) {
    const sent = await interaction.reply({
      embeds: [
        createEmbed('info', false)
          .setTitle('🏓 Measuring latency...')
          .setDescription('Calculating ping...'),
      ],
      fetchReply: true,
    });

    const roundtrip = sent.createdTimestamp - interaction.createdTimestamp;
    const wsLatency = interaction.client.ws.ping;

    const embed = createEmbed('primary')
      .setTitle('🏓 Pong!')
      .setDescription('Phoenix is online and responding.')
      .addFields(
        {
          name: '📡 Roundtrip Latency',
          value: `\`${roundtrip}ms\``,
          inline: true,
        },
        {
          name: '💓 WebSocket Heartbeat',
          value: `\`${wsLatency}ms\``,
          inline: true,
        },
      )
      .setFooter({ text: 'Phoenix Music' });

    await interaction.editReply({ embeds: [embed] });
  },
};
