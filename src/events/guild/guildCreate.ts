import type { BotEvent } from '@bot-types/Event.js';
import { TOKENS } from '@container/Container.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import type { GuildService } from '@services/GuildService.js';

// We capture the container at module load time via a closure set in index.ts
let _guildService: GuildService | null = null;

export function setGuildService(svc: GuildService): void {
  _guildService = svc;
}

const logger = LoggerFactory.getLogger('Event:guildCreate');

export const event: BotEvent<'guildCreate'> = {
  name: 'guildCreate',
  once: false,

  async execute(guild) {
    logger.info(
      { guildId: guild.id, name: guild.name, memberCount: guild.memberCount },
      'Bot joined a new guild',
    );

    if (!_guildService) {
      logger.warn('GuildService not initialised — skipping guild upsert');
      return;
    }

    await _guildService.upsertGuild({
      discordId: guild.id,
      name: guild.name,
      ownerId: guild.ownerId,
      iconUrl: guild.iconURL(),
      locale: guild.preferredLocale,
    });

    logger.info({ guildId: guild.id }, 'Guild registered in database');

    // Synchronize slash commands for the newly joined guild to make them instantly available
    try {
      const commandsData = Array.from(guild.client.commands.values()).map((cmd) =>
        cmd.data.toJSON(),
      );
      logger.info(
        { guildId: guild.id, name: guild.name, count: commandsData.length },
        '🔄 Synchronizing commands to newly joined guild...',
      );
      await guild.commands.set(commandsData);
      logger.info({ guildId: guild.id }, '✅ Guild commands synchronized successfully');
    } catch (err: any) {
      logger.error({ err, guildId: guild.id }, '❌ Failed to synchronize guild commands on join');
    }
  },
};
