import type { BotEvent } from '@bot-types/Event.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';

const logger = LoggerFactory.getLogger('Event:warn');

export const event: BotEvent<'warn'> = {
  name: 'warn',
  once: false,

  async execute(message) {
    logger.warn({ message }, 'Discord client warning');
  },
};
