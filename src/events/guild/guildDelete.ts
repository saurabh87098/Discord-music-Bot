import type { BotEvent } from '@bot-types/Event.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import type { GuildService } from '@services/GuildService.js';

let _guildService: GuildService | null = null;

export function setGuildService(svc: GuildService): void {
  _guildService = svc;
}

const logger = LoggerFactory.getLogger('Event:guildDelete');

export const event: BotEvent<'guildDelete'> = {
  name: 'guildDelete',
  once: false,

  async execute(guild) {
    logger.info({ guildId: guild.id, name: guild.name }, 'Bot removed from guild');

    if (!_guildService) {
      logger.warn('GuildService not initialised — skipping guild deactivation');
      return;
    }

    await _guildService.deactivateGuild(guild.id);
    logger.info({ guildId: guild.id }, 'Guild marked inactive');
  },
};
