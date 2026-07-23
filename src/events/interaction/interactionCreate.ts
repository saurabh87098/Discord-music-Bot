import type { BotEvent } from '@bot-types/Event.js';
import { env, ownerIds } from '@config/env.js';
import type { Container } from '@container/Container.js';
import { TOKENS } from '@container/Container.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import { ErrorHandler, handleAutocompleteError } from '@middleware/ErrorHandler.js';
import { type MusicService } from '@music/MusicService.js';
import { type QueueService } from '@music/QueueService.js';
import { MusicEmbeds } from '@music/utils/MusicEmbeds.js';
import type { GuildService } from '@services/GuildService.js';
import { warnEmbed, successEmbed, infoEmbed } from '@utils/embed.js';
import {
  InteractionType,
  Collection,
  PermissionsBitField,
  ActionRowBuilder,
  type GuildMember,
} from 'discord.js';

const logger = LoggerFactory.getLogger('Event:interactionCreate');

/**
 * Maximum time (ms) allowed for the DJ settings DB read before we skip the
 * check and let the command proceed. This prevents DiscordAPIError 10062
 * (Unknown interaction) caused by consuming the 3-second interaction window
 * with a slow database round-trip before command.execute() can call deferReply().
 *
 * 400ms leaves ≥2600ms for the command's own middleware and deferReply().
 */
const DJ_SETTINGS_TIMEOUT_MS = 400;

// Container is injected at bootstrap time
let _container: Container | null = null;

export function setContainer(container: Container): void {
  logger.info({ hasContainer: !!container }, 'setContainer called on interactionCreate event');
  _container = container;
}

// In-memory cooldowns store: Map<CommandName, Map<UserId, ExpirationTimestampMs>>
const cooldowns = new Collection<string, Collection<string, number>>();

// ── Safe interaction acknowledgement helpers ──────────────────────────────────
//
// Discord errors we must never propagate:
//   10062 — Unknown interaction (interaction token expired after 3 seconds)
//   40060 — Interaction has already been acknowledged
//
// Strategy: every ack call is wrapped in a try/catch that eats 10062 and 40060.

const IGNORED_DISCORD_CODES = new Set([10062, 40060]);

function isIgnorableDiscordError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as any).code;
  return IGNORED_DISCORD_CODES.has(code);
}

async function safeDefer(interaction: any): Promise<boolean> {
  try {
    if (!interaction.replied && !interaction.deferred) {
      await interaction.deferUpdate();
      return true;
    }
    return false;
  } catch (err) {
    if (isIgnorableDiscordError(err)) return false;
    throw err;
  }
}

async function safeReply(interaction: any, options: any): Promise<void> {
  try {
    if (interaction.replied) {
      await interaction.followUp({ ...options, ephemeral: true });
    } else if (interaction.deferred) {
      await interaction.editReply(options);
    } else {
      await interaction.reply({ ...options, ephemeral: true });
    }
  } catch (err) {
    if (isIgnorableDiscordError(err)) return;
    throw err;
  }
}

export const event: BotEvent<'interactionCreate'> = {
  name: 'interactionCreate',
  once: false,

  async execute(interaction) {
    const tStart = Date.now();

    // ── Slash Commands ────────────────────────────────────────────────────
    if (interaction.isChatInputCommand()) {
      const mwT0 = tStart;
      logger.debug(
        {
          step: 'MW:entry',
          interactionId: interaction.id,
          command: interaction.commandName,
          userId: interaction.user.id,
          guildId: interaction.guildId,
          deferred: interaction.deferred,
          replied: interaction.replied,
        },
        'Slash command received',
      );

      const command = interaction.client.commands.get(interaction.commandName);

      if (!command) {
        logger.warn({ command: interaction.commandName }, 'Unknown command received');
        if (!interaction.replied && !interaction.deferred) {
          await interaction.reply({
            content: '⚠️ Unknown command. It may have been removed.',
            ephemeral: true,
          });
        }
        return;
      }

      if (!_container) {
        logger.error('Container not initialised — cannot execute command');
        if (!interaction.replied && !interaction.deferred) {
          await interaction.reply({
            content: '❌ Bot is not fully initialized. Please try again in a moment.',
            ephemeral: true,
          });
        }
        return;
      }

      // ── Ensure user & guild exist in database (non-blocking) ──────────────
      const prisma = _container.resolve<any>(TOKENS.PrismaClient);
      prisma.user
        .upsert({
          where: { discordId: interaction.user.id },
          update: {
            username: interaction.user.username,
            displayName: interaction.user.displayName || interaction.user.username,
          },
          create: {
            discordId: interaction.user.id,
            username: interaction.user.username,
            displayName: interaction.user.displayName || interaction.user.username,
            preferences: {},
          },
        })
        .then(() => {
          if (interaction.guildId) {
            return prisma.guild.upsert({
              where: { discordId: interaction.guildId },
              update: { name: interaction.guild?.name || `Server ${interaction.guildId}` },
              create: {
                discordId: interaction.guildId,
                name: interaction.guild?.name || `Server ${interaction.guildId}`,
                ownerId: interaction.guild?.ownerId || '',
                locale: interaction.guildLocale || 'en-US',
                settings: {},
              },
            });
          }
        })
        .catch((dbErr: unknown) => {
          logger.warn({ dbErr }, 'Background DB upsert failed for user/guild');
        });

      // ── 1. Guild Only Check ─────────────────────────────────────────────
      if (command.meta?.guildOnly && !interaction.guildId) {
        if (!interaction.replied && !interaction.deferred) {
          await interaction.reply({
            embeds: [warnEmbed('Guild Only', 'This command can only be used in servers.')],
            ephemeral: true,
          });
        }
        return;
      }

      // ── 2. Owner Only Check ─────────────────────────────────────────────
      if (command.meta?.ownerOnly) {
        if (!ownerIds.includes(interaction.user.id)) {
          if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({
              embeds: [
                warnEmbed('Access Denied', 'This command is restricted to the bot developers.'),
              ],
              ephemeral: true,
            });
          }
          return;
        }
      }

      // ── 3. Cooldowns Manager ────────────────────────────────────────────
      const cooldownAmount = (command.meta?.cooldown ?? 0) * 1000;
      if (cooldownAmount > 0) {
        if (!cooldowns.has(command.data.name)) {
          cooldowns.set(command.data.name, new Collection());
        }
        const now = Date.now();
        const timestamps = cooldowns.get(command.data.name)!;
        const expirationTime = timestamps.get(interaction.user.id) ?? 0;
        if (now < expirationTime) {
          const timeLeft = ((expirationTime - now) / 1000).toFixed(1);
          if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({
              embeds: [
                warnEmbed(
                  'Command on Cooldown',
                  `Please wait **${timeLeft}s** before using \`/${command.data.name}\` again.`,
                ),
              ],
              ephemeral: true,
            });
          }
          return;
        }
        timestamps.set(interaction.user.id, now + cooldownAmount);
        setTimeout(() => timestamps.delete(interaction.user.id), cooldownAmount);
      }

      // ── 4. DJ & Voice Permissions Validation ─────────────────────────────
      if (command.meta?.category === 'music' && interaction.guildId) {
        const djT0 = Date.now();
        const guildService = _container.resolve<GuildService>(TOKENS.GuildService);
        try {
          const settingsOrTimeout = await Promise.race([
            guildService.getGuildSettings(interaction.guildId),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), DJ_SETTINGS_TIMEOUT_MS)),
          ]);

          if (settingsOrTimeout === null) {
            logger.warn(
              {
                interactionId: interaction.id,
                command: interaction.commandName,
                elapsedMs: Date.now() - mwT0,
              },
              'DJ settings DB read timed out — skipping check',
            );
          } else {
            const settings = settingsOrTimeout;

            if (settings.djChannelId && interaction.channelId !== settings.djChannelId) {
              const isAdmin = interaction.memberPermissions?.has(
                PermissionsBitField.Flags.Administrator,
              );
              if (!isAdmin) {
                if (!interaction.replied && !interaction.deferred) {
                  await interaction.reply({
                    embeds: [
                      warnEmbed(
                        'Wrong Channel',
                        `Music commands are restricted to <#${settings.djChannelId}> in this server.`,
                      ),
                    ],
                    ephemeral: true,
                  });
                }
                return;
              }
            }

            const isModifyingCommand = ![
              'ping',
              'help',
              'stats',
              'nowplaying',
              'queue',
              'history',
            ].includes(interaction.commandName);
            if (isModifyingCommand && settings.djRoleIds && settings.djRoleIds.length > 0) {
              const member = interaction.member;
              if (member && 'roles' in member) {
                const hasDJRole = settings.djRoleIds.some((roleId) =>
                  Array.isArray(member.roles)
                    ? member.roles.includes(roleId)
                    : member.roles.cache.has(roleId),
                );
                const isAdmin = interaction.memberPermissions?.has(
                  PermissionsBitField.Flags.Administrator,
                );
                const isOwner = interaction.guild?.ownerId === interaction.user.id;
                if (!hasDJRole && !isAdmin && !isOwner) {
                  if (!interaction.replied && !interaction.deferred) {
                    await interaction.reply({
                      embeds: [
                        warnEmbed(
                          'DJ Role Required',
                          `You need a DJ role to use \`/${interaction.commandName}\`.`,
                        ),
                      ],
                      ephemeral: true,
                    });
                  }
                  return;
                }
              }
            }
          }
        } catch (err) {
          logger.warn(
            { err, guildId: interaction.guildId, elapsedMs: Date.now() - mwT0 },
            'DJ settings check failed — skipping',
          );
        }
      }

      const preExecElapsed = Date.now() - mwT0;
      logger.info(
        {
          step: 'MW:pre_execute',
          interactionId: interaction.id,
          command: interaction.commandName,
          middlewareElapsedMs: preExecElapsed,
          windowRemainingMs: Math.max(0, 3000 - preExecElapsed),
        },
        'Executing slash command',
      );

      try {
        await command.execute(interaction, _container);
      } catch (error) {
        await ErrorHandler.handleCommandError(interaction, error);
      }
      return;
    }

    // ── Autocomplete ──────────────────────────────────────────────────────
    if (interaction.type === InteractionType.ApplicationCommandAutocomplete) {
      const command = interaction.client.commands.get(interaction.commandName);
      if (!command?.autocomplete || !_container) return;
      try {
        await command.autocomplete(interaction, _container);
      } catch (error) {
        await handleAutocompleteError(interaction, error);
      }
      return;
    }

    // ── Button & StringSelectMenu — Music Control Panel ───────────────────
    //
    // Only handles customIds prefixed with "music:".
    // All other component interactions are silently ignored.
    //
    // Acknowledgement rules (to prevent 10062 / 40060):
    //   1. Always deferUpdate() FIRST — this acknowledges the interaction with
    //      no visible loading state, giving us time for async operations.
    //   2. All subsequent Discord calls use editReply() or followUp().
    //   3. Every Discord call is wrapped to eat 10062 and 40060 silently.
    //
    if (interaction.isButton() || interaction.isStringSelectMenu()) {
      const customId = interaction.customId;

      if (!customId.startsWith('music:')) {
        logger.debug({ customId }, 'Component interaction skipped — not a music: prefix');
        return;
      }

      if (!interaction.guildId) {
        logger.warn({ customId }, 'Component interaction skipped — no guildId');
        return;
      }

      if (!_container) {
        logger.error({ customId }, 'Component interaction skipped — container not initialized');
        return;
      }

      const guildId = interaction.guildId;
      const messageId = interaction.message.id;
      const userId = interaction.user.id;
      const tBtn = Date.now();

      logger.debug(
        { customId, guildId, messageId, userId },
        '🔘 Music component interaction received',
      );

      // ── Step 1: Immediately acknowledge to prevent 10062 ──────────────
      // deferUpdate() must be the FIRST Discord call. Any await before this
      // that takes > 3s will cause 10062 (Unknown Interaction).
      const acknowledged = await safeDefer(interaction);
      if (!acknowledged && !interaction.deferred && !interaction.replied) {
        // Failed to acknowledge and interaction is not already handled — bail
        logger.warn({ customId, guildId, messageId }, 'Could not acknowledge component — skipping');
        return;
      }

      // ── Step 2: Resolve services ───────────────────────────────────────
      const musicService = _container.resolve<MusicService>(TOKENS.MusicService);
      const queueService = _container.resolve<QueueService>(TOKENS.QueueService);

      // ── Step 3: Validate the interaction is from the ACTIVE message ────
      //
      // STALE CHECK RULES:
      //   We only mark an interaction as stale if the message that triggered
      //   it is NOT the currently stored active Now Playing message.
      //   This prevents race conditions where a mid-transition message is
      //   incorrectly rejected.
      //
      // We do NOT check playback session ID or track URI here because those
      // can update asynchronously (e.g. during a skip), causing false stales.
      //
      const activeMessage = await musicService.getActiveMessage(guildId);
      const isStaleMessage = activeMessage ? messageId !== activeMessage.messageId : false;

      if (isStaleMessage) {
        logger.info(
          { customId, guildId, messageId, activeMessageId: activeMessage?.messageId },
          '🔘 Component from stale Now Playing message — ignoring silently',
        );
        // No reply needed — deferUpdate already acknowledged it with no visible effect
        return;
      }

      // ── Step 4: Validate player and current track ──────────────────────
      const player = musicService.getPlayerOrNull(guildId);

      if (!player) {
        await safeReply(interaction, {
          embeds: [
            warnEmbed(
              'Player Not Found',
              'No music player is active in this server. Use `/play` to start.',
            ),
          ],
        });
        return;
      }

      // ── Step 5: Voice channel validation ──────────────────────────────
      const member = interaction.member as GuildMember | null;
      const userVoiceChannelId = member?.voice?.channelId ?? null;

      if (
        userVoiceChannelId &&
        player.voiceChannelId &&
        userVoiceChannelId !== player.voiceChannelId
      ) {
        await safeReply(interaction, {
          embeds: [
            warnEmbed(
              'Wrong Voice Channel',
              `You must be in <#${player.voiceChannelId}> to control music.`,
            ),
          ],
        });
        return;
      }

      // ── Step 6: Dispatch the action ───────────────────────────────────
      try {
        await handleMusicComponent(
          customId,
          interaction,
          musicService,
          queueService,
          guildId,
          player,
        );

        logger.debug(
          { customId, guildId, elapsedMs: Date.now() - tBtn },
          '🔘 Music component handled successfully',
        );

        // ── Step 7: Refresh the Now Playing embed in-place ────────────
        // Skip refresh for actions that destroy the player or skip (trackStart will re-send)
        const skipRefresh = [
          'music:skip',
          'music:previous',
          'music:stop',
          'music:disconnect',
        ].includes(customId);

        if (
          !skipRefresh &&
          player &&
          player.queue.current &&
          musicService.getPlayerOrNull(guildId)
        ) {
          try {
            const updatedEmbed = MusicEmbeds.nowPlaying(
              player.queue.current,
              player,
              interaction.client,
            );
            const updatedButtons = MusicEmbeds.controlPanel(player);
            const updatedMenus = MusicEmbeds.controlMenus(player);

            if (interaction.replied || interaction.deferred) {
              await interaction
                .editReply({
                  embeds: [updatedEmbed],
                  components: [...updatedButtons, ...updatedMenus],
                })
                .catch((err: any) => {
                  if (!isIgnorableDiscordError(err)) {
                    logger.warn(
                      { err, customId, guildId },
                      'Failed to refresh Now Playing embed after component action',
                    );
                  }
                });
            }
          } catch (refreshErr: any) {
            if (!isIgnorableDiscordError(refreshErr)) {
              logger.warn(
                { err: refreshErr, customId, guildId },
                'Exception during Now Playing embed refresh',
              );
            }
          }
        }
      } catch (err: any) {
        logger.error({ err, customId, guildId }, 'Music component action failed');
        await safeReply(interaction, {
          embeds: [
            warnEmbed(
              'Action Failed',
              err.message || 'Could not complete the requested player operation.',
            ),
          ],
        });
      }

      return;
    }
  },
};

// ── Music component action dispatcher ────────────────────────────────────────

async function handleMusicComponent(
  customId: string,
  interaction: any,
  musicService: MusicService,
  queueService: QueueService,
  guildId: string,
  player: any,
): Promise<void> {
  // ── Buttons ───────────────────────────────────────────────────────────────

  if (customId === 'music:pause') {
    if (player.paused) {
      await musicService.resume(guildId, true);
      await safeReply(interaction, {
        embeds: [successEmbed('▶ Resumed', 'Playback has been resumed.')],
      });
    } else {
      await musicService.pause(guildId, true);
      await safeReply(interaction, {
        embeds: [
          successEmbed('⏸ Paused', 'Playback has been paused. Use the Resume button to continue.'),
        ],
      });
    }
    return;
  }

  if (customId === 'music:skip') {
    const skipped = await musicService.skip(guildId, 1);
    await safeReply(interaction, {
      embeds: [
        successEmbed(
          '⏭ Skipped',
          skipped ? `Skipped **${skipped.info.title}**.` : 'Track skipped.',
        ),
      ],
    });
    return;
  }

  if (customId === 'music:previous') {
    const previous = await musicService.back(guildId);
    await safeReply(interaction, {
      embeds: [
        successEmbed(
          '⏮ Previous Track',
          previous ? `Now playing **${previous.info.title}**.` : 'Playing previous track.',
        ),
      ],
    });
    return;
  }

  if (customId === 'music:stop') {
    await musicService.stop(guildId);
    await safeReply(interaction, {
      embeds: [successEmbed('⏹ Stopped', 'Playback stopped and queue cleared.')],
    });
    return;
  }

  if (customId === 'music:disconnect') {
    await musicService.disconnect(guildId);
    await safeReply(interaction, {
      embeds: [successEmbed('👋 Disconnected', 'Left the voice channel.')],
    });
    return;
  }

  if (customId === 'music:shuffle') {
    await musicService.shuffle(guildId, true);
    await safeReply(interaction, {
      embeds: [successEmbed('🔀 Shuffled', 'Queue has been shuffled.')],
    });
    return;
  }

  if (customId === 'music:loop') {
    const current = player.repeatMode || 'off';
    const next = current === 'off' ? 'track' : current === 'track' ? 'queue' : 'off';
    await musicService.toggleLoop(guildId, next, true);
    const labels: Record<string, string> = {
      off: '🔁 Loop Off',
      track: '🔂 Loop: Track',
      queue: '🔁 Loop: Queue',
    };
    await safeReply(interaction, {
      embeds: [successEmbed('🔁 Loop Updated', `Loop mode set to **${labels[next] ?? next}**.`)],
    });
    return;
  }

  if (customId === 'music:volume_down') {
    const newVol = Math.max(0, (player.volume ?? 100) - 10);
    await musicService.setVolume(guildId, newVol, true);
    await safeReply(interaction, {
      embeds: [successEmbed('🔉 Volume Down', `Volume set to **${newVol}%**.`)],
    });
    return;
  }

  if (customId === 'music:volume_up') {
    const newVol = Math.min(100, (player.volume ?? 100) + 10);
    await musicService.setVolume(guildId, newVol, true);
    await safeReply(interaction, {
      embeds: [successEmbed('🔊 Volume Up', `Volume set to **${newVol}%**.`)],
    });
    return;
  }

  if (customId === 'music:queue') {
    const tracks = player.queue.tracks;
    const current = player.queue.current;
    if (!current) {
      await safeReply(interaction, {
        embeds: [warnEmbed('Queue Empty', 'Nothing is currently playing.')],
      });
      return;
    }
    const lines: string[] = [`**Now Playing:** ${current.info.title}`];
    if (tracks.length === 0) {
      lines.push('\n*No tracks in queue.*');
    } else {
      const preview = tracks.slice(0, 10);
      preview.forEach((t: any, i: number) => {
        lines.push(`**${i + 1}.** ${t.info.title}`);
      });
      if (tracks.length > 10) {
        lines.push(`*...and ${tracks.length - 10} more tracks.*`);
      }
    }
    await safeReply(interaction, { embeds: [infoEmbed('📋 Queue', lines.join('\n'))] });
    return;
  }

  // ── Select Menus ──────────────────────────────────────────────────────────

  if (customId === 'music:select_filter') {
    if (!interaction.isStringSelectMenu()) return;
    const selected = interaction.values[0] as 'bassboost' | 'nightcore' | 'vaporwave' | 'none';
    await musicService.setFilter(guildId, selected, true);
    const labels: Record<string, string> = {
      bassboost: 'Bassboost 🔊',
      nightcore: 'Nightcore ⚡',
      vaporwave: 'Vaporwave 🌸',
      none: 'None',
    };
    await safeReply(interaction, {
      embeds: [
        successEmbed('⚡ Filter Applied', `Filter set to **${labels[selected] ?? selected}**.`),
      ],
    });
    return;
  }

  if (customId === 'music:select_eq_speed') {
    if (!interaction.isStringSelectMenu()) return;
    const value = interaction.values[0]!;

    if (value.startsWith('eq:')) {
      const preset = value.slice(3) as
        | 'rock'
        | 'pop'
        | 'electronic'
        | 'classical'
        | 'gaming'
        | 'none';
      await musicService.setEQ(guildId, preset, true);
      await safeReply(interaction, {
        embeds: [successEmbed('🎛️ EQ Updated', `EQ preset set to **${preset}**.`)],
      });
    } else if (value.startsWith('speed:')) {
      const speed = parseFloat(value.slice(6));
      if (!isNaN(speed)) {
        await musicService.setSpeed(guildId, speed, true);
        await safeReply(interaction, {
          embeds: [successEmbed('⚡ Speed Updated', `Playback speed set to **${speed}x**.`)],
        });
      }
    }
    return;
  }

  logger.warn({ customId, guildId }, 'Unknown music component customId — no handler registered');
}
