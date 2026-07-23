import type { SlashCommand } from '@bot-types/Command.js';
import { TOKENS } from '@container/Container.js';
import { type HistoryService } from '@services/HistoryService.js';
import { warnEmbed, successEmbed, infoEmbed, createEmbed } from '@utils/embed.js';
import {
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type AutocompleteInteraction,
} from 'discord.js';

export const command: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('history')
    .setDescription('Manage your search and song playback history')
    .addSubcommand((sub) =>
      sub
        .setName('view')
        .setDescription('View your search or play logs')
        .addStringOption((opt) =>
          opt
            .setName('type')
            .setDescription('Select history type')
            .setRequired(true)
            .addChoices(
              { name: 'Recent Searches', value: 'search' },
              { name: 'Recently Played Songs', value: 'played' },
            ),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('pin')
        .setDescription('Pin or unpin a history entry')
        .addStringOption((opt) =>
          opt
            .setName('item')
            .setDescription('Select the history item to pin/unpin')
            .setRequired(true)
            .setAutocomplete(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('clear')
        .setDescription('Clear all unpinned history entries')
        .addStringOption((opt) =>
          opt
            .setName('type')
            .setDescription('Clear search or play logs (defaults to all)')
            .setRequired(false)
            .addChoices(
              { name: 'Recent Searches', value: 'search' },
              { name: 'Recently Played Songs', value: 'played' },
            ),
        ),
    )
    .addSubcommand((sub) =>
      sub.setName('stats').setDescription('Show statistics about your music preferences'),
    ),

  meta: {
    category: 'music',
    cooldown: 3,
  },

  async execute(interaction: ChatInputCommandInteraction, container): Promise<void> {
    await interaction.deferReply({ ephemeral: true });

    const historyService = container.resolve<HistoryService>(TOKENS.HistoryService);
    const sub = interaction.options.getSubcommand();
    const userId = interaction.user.id;

    if (sub === 'view') {
      const type = interaction.options.getString('type', true) as 'search' | 'played';
      const history = await historyService.getHistory(userId, type);

      if (history.length === 0) {
        await interaction.editReply({
          embeds: [
            infoEmbed(
              'History Empty',
              `You don't have any history logged for **${type === 'search' ? 'searches' : 'played tracks'}** yet.`,
            ),
          ],
        });
        return;
      }

      const desc = history
        .map((h, idx) => {
          const pinSymbol = h.isPinned ? '📌 ' : '';
          return `\`${idx + 1}.\` ${pinSymbol}${h.query}`;
        })
        .join('\n');

      const embed = createEmbed('music')
        .setTitle(type === 'search' ? '🔍 Recent Searches' : '▶️ Recently Played')
        .setDescription(desc);

      await interaction.editReply({ embeds: [embed] });
      return;
    }

    if (sub === 'pin') {
      const itemId = interaction.options.getString('item', true);
      const isPinned = await historyService.togglePin(userId, itemId);

      await interaction.editReply({
        embeds: [
          successEmbed(
            isPinned ? '📌 Entry Pinned' : '📌 Entry Unpinned',
            isPinned
              ? 'Successfully pinned history entry. It will not be purged automatically.'
              : 'Successfully unpinned history entry.',
          ),
        ],
      });
      return;
    }

    if (sub === 'clear') {
      const type =
        (interaction.options.getString('type') as 'search' | 'played' | null) || undefined;
      await historyService.clearHistory(userId, type);

      await interaction.editReply({
        embeds: [
          successEmbed(
            'History Cleared',
            `Successfully cleared your unpinned **${type ? (type === 'search' ? 'searches' : 'played tracks') : 'search & play'}** logs.`,
          ),
        ],
      });
      return;
    }

    if (sub === 'stats') {
      const stats = await historyService.getFavoriteStats(userId);

      if (stats.artists.length === 0) {
        await interaction.editReply({
          embeds: [
            infoEmbed(
              'No Playback Data',
              'Play some more music to calculate your top artist stats!',
            ),
          ],
        });
        return;
      }

      const artistsList = stats.artists.map((a, idx) => `\`${idx + 1}.\` **${a}**`).join('\n');
      const embed = createEmbed('music').setTitle('📊 Your Favorite Music Stats').addFields({
        name: '🎸 Top 5 Favorite Artists',
        value: artistsList,
        inline: false,
      });

      await interaction.editReply({ embeds: [embed] });
      return;
    }
  },

  async autocomplete(interaction: AutocompleteInteraction, container): Promise<void> {
    const historyService = container.resolve<HistoryService>(TOKENS.HistoryService);
    const focused = interaction.options.getFocused();
    const userId = interaction.user.id;

    try {
      // Pull history from both searches and played tracks for auto-pin selection
      const searches = await historyService.getHistory(userId, 'search');
      const played = await historyService.getHistory(userId, 'played');

      const items = [...searches, ...played]
        .filter((h) => h.query.toLowerCase().includes(focused.toLowerCase()))
        .slice(0, 25);

      await interaction.respond(
        items.map((h) => {
          const typeLabel = h.type === 'search' ? '[Search]' : '[Played]';
          return {
            name: `${typeLabel} ${h.query.substring(0, 80)}`,
            value: h.id,
          };
        }),
      );
    } catch {
      await interaction.respond([]);
    }
  },
};
