import type { BotEvent } from '@bot-types/Event.js';
import { env } from '@config/env.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import { ActivityType } from 'discord.js';

const logger = LoggerFactory.getLogger('Event:ready');

export const event: BotEvent<'ready'> = {
  name: 'ready',
  once: true,

  async execute(client) {
    logger.info(
      {
        username: client.user.tag,
        guildCount: client.guilds.cache.size,
        userId: client.user.id,
      },
      '🔥 Phoenix is online!',
    );

    // Set bot activity status
    client.user.setPresence({
      activities: [
        {
          name: env.BOT_STATUS,
          type: ActivityType.Listening,
        },
      ],
      status: 'online',
    });

    logger.info({ status: env.BOT_STATUS }, 'Bot presence set');

    // ── IMPORTANT: Slash commands are NOT registered here. ──────────────────
    //
    // Previously this handler called both:
    //   client.application.commands.set()   → global registration
    //   devGuild.commands.set()             → guild registration
    //
    // Combined with `npm run commands:deploy` in dev.sh (also guild-scoped),
    // this produced THREE registrations → every command appeared 3× in Discord.
    //
    // Slash commands are now deployed exclusively via:
    //   npm run commands:deploy     (scripts/deploy-commands.ts)
    //
    // That script registers to ONE scope only (guild if DISCORD_GUILD_ID is
    // set, otherwise global). dev.sh calls it once before the bot starts.
    // Never register commands inside the ready event.
    // ────────────────────────────────────────────────────────────────────────

    // Print invite URL for convenience
    const inviteUrl = `https://discord.com/api/oauth2/authorize?client_id=${client.user.id}&permissions=3491328&scope=bot%20applications.commands`;
    logger.info(
      { inviteUrl },
      '🔗 Bot Invite URL (ensure both bot and applications.commands scopes are checked)',
    );
  },
};
