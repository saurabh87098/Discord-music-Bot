import type { BotEvent } from '@bot-types/Event.js';
import type { Container } from '@container/Container.js';
import { TOKENS } from '@container/Container.js';
import type { MusicService } from '@music/MusicService.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';

const logger = LoggerFactory.getLogger('Event:voiceStateUpdate');

let _container: Container | null = null;

export function setContainer(container: Container): void {
  _container = container;
}

export const event: BotEvent<'voiceStateUpdate'> = {
  name: 'voiceStateUpdate',
  once: false,
  async execute(oldState, newState) {
    const client = newState.client;
    // Check if the update is for the bot itself
    if (newState.id !== client.user?.id) return;

    if (!_container) return;

    const musicService = _container.resolve<MusicService>(TOKENS.MusicService);
    const guildId = newState.guild.id;

    // If bot leaves the voice channel
    if (oldState.channelId && !newState.channelId) {
      logger.info({ guildId }, 'Bot was disconnected from voice channel');
      const player = musicService.getPlayerOrNull(guildId);
      if (player) {
        logger.info({ guildId }, 'Destroying player for guild after voice disconnect');
        await player.destroy();
      }
    }
  },
};
