import type { BotEvent } from '@bot-types/Event.js';
import { env } from '@config/env.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import { ActivityType, PermissionsBitField } from 'discord.js';

const logger = LoggerFactory.getLogger('Event:ready');

// Required permissions for full bot functionality:
// ViewChannel, SendMessages, EmbedLinks, AttachFiles, ReadMessageHistory, UseExternalEmojis, Connect, Speak, UseVAD
const REQUIRED_PERMISSIONS = [
  PermissionsBitField.Flags.ViewChannel,
  PermissionsBitField.Flags.SendMessages,
  PermissionsBitField.Flags.EmbedLinks,
  PermissionsBitField.Flags.AttachFiles,
  PermissionsBitField.Flags.ReadMessageHistory,
  PermissionsBitField.Flags.UseExternalEmojis,
  PermissionsBitField.Flags.Connect,
  PermissionsBitField.Flags.Speak,
  PermissionsBitField.Flags.UseVAD,
];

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

    // Calculate exact permission bitfield for invite URL
    const permBitfield = new PermissionsBitField(REQUIRED_PERMISSIONS).bitfield.toString();
    const inviteUrl = `https://discord.com/api/oauth2/authorize?client_id=${client.user.id}&permissions=${permBitfield}&scope=bot%20applications.commands`;

    logger.info(
      { inviteUrl, permissions: permBitfield },
      '🔗 Bot Invite URL (requests View Channel, Connect, Speak, Embed Links, and commands scope)',
    );
  },
};
