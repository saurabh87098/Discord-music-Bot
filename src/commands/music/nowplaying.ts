import type { SlashCommand } from '@bot-types/Command.js';
import { TOKENS } from '@container/Container.js';
import type { MusicService } from '@music/MusicService.js';
import { MusicEmbeds } from '@music/utils/MusicEmbeds.js';
import { warnEmbed } from '@utils/embed.js';
import { SlashCommandBuilder } from 'discord.js';

export const command: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('nowplaying')
    .setDescription('Display the currently playing song'),

  meta: {
    category: 'music',
    guildOnly: true,
    cooldown: 3,
  },

  async execute(interaction, container) {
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

    const currentTrack = player.queue.current;
    const embed = MusicEmbeds.nowPlaying(currentTrack, player);

    await interaction.reply({ embeds: [embed] });
  },
};
