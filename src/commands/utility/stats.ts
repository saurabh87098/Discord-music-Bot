import type { SlashCommand } from '@bot-types/Command.js';
import type { Container } from '@container/Container.js';
import { TOKENS } from '@container/Container.js';
import type { GuildService } from '@services/GuildService.js';
import type { UserService } from '@services/UserService.js';
import { createEmbed } from '@utils/embed.js';
import { formatUptime } from '@utils/format.js';
import { SlashCommandBuilder } from 'discord.js';

export const command: SlashCommand = {
  data: new SlashCommandBuilder().setName('stats').setDescription('View Phoenix bot statistics'),

  meta: {
    category: 'utility',
    cooldown: 10,
  },

  async execute(interaction, container: Container) {
    await interaction.deferReply();

    const guildService = container.resolve<GuildService>(TOKENS.GuildService);
    const userService = container.resolve<UserService>(TOKENS.UserService);

    const [guildCount, userCount] = await Promise.all([
      guildService.getActiveGuildCount(),
      userService.getTotalUserCount(),
    ]);

    const uptime = formatUptime(interaction.client.uptime ?? 0);

    const embed = createEmbed('primary')
      .setTitle('📊 Phoenix Statistics')
      .setThumbnail(interaction.client.user.displayAvatarURL())
      .addFields(
        {
          name: '🏠 Servers',
          value: `\`${guildCount.toLocaleString()}\``,
          inline: true,
        },
        {
          name: '👤 Users',
          value: `\`${userCount.toLocaleString()}\``,
          inline: true,
        },
        {
          name: '⏱ Uptime',
          value: `\`${uptime}\``,
          inline: true,
        },
        {
          name: '💓 Ping',
          value: `\`${interaction.client.ws.ping}ms\``,
          inline: true,
        },
        {
          name: '🔗 Node.js',
          value: `\`${process.version}\``,
          inline: true,
        },
        {
          name: '📦 discord.js',
          value: `\`v14\``,
          inline: true,
        },
      )
      .setFooter({ text: 'Phoenix Music • Production Ready' });

    await interaction.editReply({ embeds: [embed] });
  },
};
