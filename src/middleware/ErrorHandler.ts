import { AppError, PermissionError, ValidationError } from '@domain/errors/AppError.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import {
  type ChatInputCommandInteraction,
  type AutocompleteInteraction,
  EmbedBuilder,
  Colors,
} from 'discord.js';

const logger = LoggerFactory.getLogger('ErrorHandler');

// ── Error Embeds ──────────────────────────────────────────────────────────────

function buildErrorEmbed(title: string, description: string): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(Colors.Red)
    .setTitle(`❌ ${title}`)
    .setDescription(description)
    .setTimestamp();
}

function buildWarningEmbed(title: string, description: string): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(Colors.Orange)
    .setTitle(`⚠️ ${title}`)
    .setDescription(description)
    .setTimestamp();
}

// ── Central Error Handler ─────────────────────────────────────────────────────

/**
 * Centralised error handling for all command and event errors.
 *
 * Responsibilities:
 * - Log all errors with full context
 * - Map AppError subclasses to user-friendly Discord embeds
 * - Swallow non-operational errors from users (show generic message)
 * - Never let an uncaught error crash the bot
 */
export class ErrorHandler {
  /**
   * Handle an error thrown during slash command execution.
   * Replies to or follows up the interaction with an appropriate embed.
   */
  static async handleCommandError(
    interaction: ChatInputCommandInteraction,
    error: unknown,
  ): Promise<void> {
    const { commandName, user, guildId } = interaction;

    logger.error(
      {
        err: error instanceof Error ? error : new Error(String(error)),
        command: commandName,
        userId: user.id,
        guildId,
      },
      'Command execution failed',
    );

    const embed = ErrorHandler.mapErrorToEmbed(error);

    try {
      if (interaction.replied) {
        await interaction.followUp({ embeds: [embed], ephemeral: true });
      } else if (interaction.deferred) {
        await interaction.editReply({ embeds: [embed] });
      } else {
        await interaction.reply({ embeds: [embed], ephemeral: true });
      }
    } catch (replyError: any) {
      const code = replyError?.code ?? replyError?.status;
      if (code === 40060) {
        // Interaction was acknowledged on Discord's servers — attempt editReply / followUp fallback
        try {
          if (interaction.deferred || interaction.replied) {
            await interaction.followUp({ embeds: [embed], ephemeral: true });
          } else {
            await interaction.editReply({ embeds: [embed] });
          }
        } catch {
          logger.warn(
            { command: commandName, errCode: code },
            'Interaction already acknowledged (40060) — error response ignored',
          );
        }
      } else if (code === 10062) {
        logger.warn(
          { command: commandName, errCode: code },
          'Interaction expired (10062) — error response ignored',
        );
      } else {
        logger.error({ err: replyError }, 'Failed to send error response to interaction');
      }
    }
  }

  /**
   * Handle an error thrown during event processing.
   * Logs the error — events don't have a Discord response channel.
   */
  static handleEventError(eventName: string, error: unknown): void {
    logger.error(
      {
        err: error instanceof Error ? error : new Error(String(error)),
        event: eventName,
      },
      'Event handler failed',
    );
  }

  /**
   * Map an error to a Discord embed appropriate for user display.
   */
  private static mapErrorToEmbed(error: unknown): EmbedBuilder {
    if (error instanceof PermissionError) {
      return buildWarningEmbed('Permission Denied', error.message);
    }

    if (error instanceof ValidationError) {
      return buildWarningEmbed('Invalid Input', error.message);
    }

    if (error instanceof AppError && error.isOperational) {
      return buildErrorEmbed('Command Failed', error.message);
    }

    // Non-operational / unexpected error — don't expose internals
    return buildErrorEmbed(
      'Unexpected Error',
      'Something went wrong while processing your request. Please try again later.',
    );
  }

  /**
   * Determine whether a process should exit for this error.
   * Only non-operational (programmer) errors should crash the process.
   */
  static isCrashWorthy(error: unknown): boolean {
    if (error instanceof AppError) {
      return !error.isOperational;
    }

    if (error && typeof error === 'object') {
      const name = (error as any).name;
      const code = (error as any).code;

      if (
        name === 'DiscordAPIError' ||
        code === 10062 || // Unknown interaction
        code === 40060 || // Interaction already acknowledged
        code === 'ECONNRESET' ||
        code === 'ETIMEDOUT' ||
        code === 'EPIPE'
      ) {
        return false;
      }
    }

    // Default to true for standard JS runtime errors (TypeError, ReferenceError, etc.)
    const err = error as any;
    if (err instanceof TypeError || err instanceof ReferenceError || err instanceof SyntaxError) {
      return true;
    }

    return false;
  }
}

/**
 * Handle errors during autocomplete — respond with empty choices.
 *
 * IMPORTANT: Only calls respond() if the interaction has NOT already been
 * acknowledged. This prevents DiscordAPIError[40060] when the autocomplete
 * handler itself called respond() before throwing.
 */
export async function handleAutocompleteError(
  interaction: AutocompleteInteraction,
  error: unknown,
): Promise<void> {
  logger.warn(
    {
      err: error instanceof Error ? error : new Error(String(error)),
      command: interaction.commandName,
      interactionId: interaction.id,
      userId: interaction.user.id,
      guildId: interaction.guildId,
      query: interaction.options.getFocused(),
      alreadyResponded: interaction.responded,
    },
    'Autocomplete handler failed',
  );

  // Guard: only respond if we haven't already — prevents 40060
  if (interaction.responded) return;

  try {
    await interaction.respond([]);
  } catch {
    // Ignore — interaction may have expired (10062) or already acknowledged
  }
}
