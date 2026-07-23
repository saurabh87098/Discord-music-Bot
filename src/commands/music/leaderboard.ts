import type { SlashCommand } from '@bot-types/Command.js';
import { TOKENS } from '@container/Container.js';
import { formatMs } from '@music/utils/TrackUtils.js';
import { type StatsService } from '@services/StatsService.js';
import { warnEmbed, createEmbed } from '@utils/embed.js';
import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';

export const command: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('leaderboard')
    .setDescription('Display server music stats and listener leaderboards')
    .addStringOption((opt) =>
      opt
        .setName('type')
        .setDescription('Type of leaderboard')
        .setRequired(true)
        .addChoices(
          { name: 'Top Listeners 👤', value: 'listeners' },
          { name: 'Top Songs 🎵', value: 'songs' },
        ),
    )
    .addStringOption((opt) =>
      opt
        .setName('timeframe')
        .setDescription('Filter stats by time window (defaults to all-time)')
        .setRequired(false)
        .addChoices(
          { name: 'Past 24 Hours ⏰', value: 'day' },
          { name: 'Past 7 Days 📅', value: 'week' },
          { name: 'Past Month 🌙', value: 'month' },
          { name: 'All-Time ♾️', value: 'all' },
        ),
    ),

  meta: {
    category: 'music',
    cooldown: 5,
  },

  async execute(interaction: ChatInputCommandInteraction, container): Promise<void> {
    await interaction.deferReply();

    const statsService = container.resolve<StatsService>(TOKENS.StatsService);
    const type = interaction.options.getString('type', true);
    const timeframe =
      (interaction.options.getString('timeframe') as 'day' | 'week' | 'month' | 'all') || 'all';

    const timeframeLabels = {
      day: 'Past 24 Hours',
      week: 'Past 7 Days',
      month: 'Past Month',
      all: 'All-Time',
    };

    if (type === 'listeners') {
      const records = await statsService.getTopListenersLeaderboard(timeframe);

      if (records.length === 0) {
        await interaction.editReply({
          embeds: [
            warnEmbed(
              'Leaderboard Empty',
              `No listening logs were recorded during this time window (${timeframeLabels[timeframe]}).`,
            ),
          ],
        });
        return;
      }

      const desc = records
        .map((r, idx) => {
          const userMention = `<@${r.userId}>`;
          const count = r._count.id;
          const duration = formatMs(r._sum.durationMs || 0);
          return `\`#${idx + 1}.\` ${userMention} — **${count}** plays (\`${duration}\`)`;
        })
        .join('\n');

      const embed = createEmbed('music')
        .setTitle(`👤 Top Listeners Leaderboard (${timeframeLabels[timeframe]})`)
        .setDescription(desc);

      await interaction.editReply({ embeds: [embed] });
      return;
    }

    if (type === 'songs') {
      const records = await statsService.getTopSongsLeaderboard(timeframe);

      if (records.length === 0) {
        await interaction.editReply({
          embeds: [
            warnEmbed(
              'Leaderboard Empty',
              `No songs were logged playing during this timeframe (${timeframeLabels[timeframe]}).`,
            ),
          ],
        });
        return;
      }

      const desc = records
        .map((r, idx) => {
          const title = r.trackTitle;
          const artist = r.author;
          const plays = r._count.id;
          return `\`#${idx + 1}.\` **${title}** by *${artist}* — **${plays}** plays`;
        })
        .join('\n');

      const embed = createEmbed('music')
        .setTitle(`🎵 Top Songs Leaderboard (${timeframeLabels[timeframe]})`)
        .setDescription(desc);

      await interaction.editReply({ embeds: [embed] });
      return;
    }
  },
};
