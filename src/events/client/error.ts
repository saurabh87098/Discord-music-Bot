import type { BotEvent } from '@bot-types/Event.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';

const logger = LoggerFactory.getLogger('Event:error');

export const event: BotEvent<'error'> = {
  name: 'error',
  once: false,

  async execute(error) {
    logger.error({ err: error }, 'Discord client error');
  },
};
