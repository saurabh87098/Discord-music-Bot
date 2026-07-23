import type { SlashCommand } from '@bot-types/Command.js';
import { createEmbed } from '@utils/embed.js';
import { SlashCommandBuilder } from 'discord.js';

export const command: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('help')
    .setDescription('View all available Phoenix commands')
    .addStringOption((opt) =>
      opt
        .setName('command')
        .setDescription('Get detailed help for a specific command')
        .setRequired(false),
    ),

  meta: {
    category: 'utility',
    cooldown: 5,
  },

  async execute(interaction) {
    const searchName = interaction.options.getString('command');

    if (searchName) {
      const target = interaction.client.commands.get(searchName.toLowerCase().replace('/', ''));
      if (!target) {
        await interaction.reply({
          content: `⚠️ Command \`/${searchName}\` was not found.`,
          ephemeral: true,
        });
        return;
      }

      const embed = createEmbed('primary')
        .setTitle(`📚 Help: /${target.data.name}`)
        .setDescription(target.data.description || 'No description provided.')
        .addFields(
          {
            name: '⏱ Cooldown',
            value: `\`${target.meta?.cooldown ?? 0} seconds\``,
            inline: true,
          },
          {
            name: '📌 Category',
            value: `\`${target.meta?.category || 'General'}\``,
            inline: true,
          },
          {
            name: '🔒 Restrictions',
            value: target.meta?.ownerOnly
              ? '`Developer Only`'
              : target.meta?.guildOnly
                ? '`Server Only`'
                : '`None`',
            inline: true,
          },
        );

      await interaction.reply({ embeds: [embed] });
      return;
    }

    const commandList = Array.from(interaction.client.commands.values());
    const categories = [...new Set(commandList.map((c) => c.meta?.category || 'general'))];

    const embed = createEmbed('primary')
      .setTitle('🔥 Phoenix — Command Reference')
      .setDescription(
        'Phoenix is a premium enterprise-grade music bot. Use `/help [command]` for detailed info on a specific command.\n\u200b',
      )
      .setThumbnail(interaction.client.user.displayAvatarURL());

    for (const category of categories) {
      // Hide ownerOnly developer commands from standard list
      const cmds = commandList.filter(
        (c) => (c.meta?.category || 'general') === category && !c.meta?.ownerOnly,
      );
      if (cmds.length === 0) continue;

      const value = cmds.map((c) => `**/${c.data.name}** — ${c.data.description}`).join('\n');
      embed.addFields({
        name: `${categoryEmoji(category)} ${capitalize(category)} Commands`,
        value,
      });
    }

    embed
      .addFields({ name: '\u200b', value: '\u200b' })
      .setFooter({ text: 'Phoenix Music • Play premium audio seamlessly.' });

    await interaction.reply({ embeds: [embed], ephemeral: false });
  },
};

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function categoryEmoji(category: string): string {
  const map: Record<string, string> = {
    utility: '🛠',
    music: '🎵',
    admin: '⚙️',
  };
  return map[category] ?? '📌';
}
