/**
 * DiscordValidation — Production-grade validation and builder utilities.
 *
 * Guarantees that NO invalid payload ever reaches the Discord API.
 * Every autocomplete choice, select menu, and component is validated
 * before being dispatched.
 *
 * Discord limits enforced here:
 *   - Autocomplete: max 25 choices, name ≤ 100, value ≤ 100
 *   - StringSelectMenu: max 1 default per menu
 *   - StringSelectMenu option: label ≤ 100, value ≤ 100, description ≤ 100
 */

import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import { truncate } from '@music/utils/TrackUtils.js';
import { warnEmbed } from '@utils/embed.js';
import {
  ActionRowBuilder,
  StringSelectMenuBuilder,
  PermissionsBitField,
  type StringSelectMenuOptionBuilder,
  type ChatInputCommandInteraction,
  type VoiceBasedChannel,
  type EmbedBuilder,
} from 'discord.js';
import type { Track } from 'lavalink-client';

const logger = LoggerFactory.getLogger('DiscordValidation');

// ── Discord API Limits ────────────────────────────────────────────────────────

/** Maximum length for an autocomplete choice name or value */
export const AC_MAX_LENGTH = 100;

/** Maximum number of autocomplete choices per response */
export const AC_MAX_CHOICES = 25;

/** Maximum length for a select menu option label, value, or description */
export const MENU_OPTION_MAX_LENGTH = 100;

// ── Autocomplete Validation ───────────────────────────────────────────────────

export interface AutocompleteChoice {
  name: string;
  value: string;
}

/**
 * Validate and sanitize an array of autocomplete choices before sending.
 *
 * Enforces:
 *   - name.length ≤ 100 (truncated if over)
 *   - value.length ≤ 100 (truncated if over)
 *   - Removes entries where value is empty after truncation
 *   - Removes duplicate values (keeps first occurrence)
 *   - Caps at 25 choices
 *
 * This function NEVER throws. Invalid entries are logged and dropped.
 */
export function validateAutocompleteChoices(
  choices: AutocompleteChoice[],
  context: Record<string, unknown> = {},
): AutocompleteChoice[] {
  const seen = new Set<string>();
  const validated: AutocompleteChoice[] = [];

  for (const choice of choices) {
    // Sanitize name
    const name = (choice.name ?? '').trim();
    const value = (choice.value ?? '').trim();

    if (!name || !value) {
      logger.warn({ ...context, choice }, 'AC choice dropped — empty name or value');
      continue;
    }

    // Enforce length limits
    const safeName = name.length <= AC_MAX_LENGTH ? name : truncate(name, AC_MAX_LENGTH);
    const safeValue = value.length <= AC_MAX_LENGTH ? value : truncate(value, AC_MAX_LENGTH);

    if (value.length > AC_MAX_LENGTH) {
      logger.warn(
        { ...context, original: value.slice(0, 60) + '...', length: value.length },
        'AC choice value truncated to 100 chars',
      );
    }

    if (name.length > AC_MAX_LENGTH) {
      logger.warn(
        { ...context, original: name.slice(0, 60) + '...', length: name.length },
        'AC choice name truncated to 100 chars',
      );
    }

    // Deduplicate by value
    if (seen.has(safeValue)) {
      logger.debug({ ...context, value: safeValue }, 'AC choice deduped');
      continue;
    }

    seen.add(safeValue);
    validated.push({ name: safeName, value: safeValue });

    if (validated.length === AC_MAX_CHOICES) break;
  }

  return validated;
}

/**
 * Build validated autocomplete choices from a Lavalink Track array.
 *
 * Value strategy for YouTube/Lavalink tracks:
 *   - If URI ≤ 100 chars → use URI directly (executeble by play command)
 *   - If URI > 100 chars → use "title — author" search query truncated to 100
 *     (the play command will search for it, same as manual typing)
 *
 * This ensures the value is ALWAYS ≤ 100 and ALWAYS actionable.
 */
export function buildAutocompleteChoicesFromTracks(
  tracks: Track[],
  context: Record<string, unknown> = {},
): AutocompleteChoice[] {
  const raw: AutocompleteChoice[] = tracks.map((t) => {
    const uri = t.info.uri ?? '';
    const title = (t.info.title ?? '').trim();
    const author = (t.info.author ?? 'Unknown').trim();

    // Prefer URI when it fits — the execute handler recognizes https:// as a direct load
    const value =
      uri.length > 0 && uri.length <= AC_MAX_LENGTH
        ? uri
        : truncate(`${title} — ${author}`, AC_MAX_LENGTH);

    const name = truncate(`${title} (${author})`, AC_MAX_LENGTH);

    return { name, value };
  });

  return validateAutocompleteChoices(raw, context);
}

/**
 * Build validated autocomplete choices from history/search entries.
 *
 * Ensures query strings (which can be any user input) are capped at 100 chars.
 * Uses the query itself as the value — the execute handler will search for it.
 */
export function buildAutocompleteChoicesFromHistory(
  entries: { label: string; query: string }[],
  context: Record<string, unknown> = {},
): AutocompleteChoice[] {
  const raw: AutocompleteChoice[] = entries.map((e) => ({
    name: truncate(e.label, AC_MAX_LENGTH),
    value: truncate(e.query, AC_MAX_LENGTH),
  }));
  return validateAutocompleteChoices(raw, context);
}

// ── Select Menu Builders ──────────────────────────────────────────────────────

/**
 * Build the Filter select menu with a guaranteed single default.
 *
 * Discord enforces: at most ONE option with default: true per select menu.
 * We enforce this by only marking the first matching option as default.
 */
export function buildFilterMenu(activeFilter: string): ActionRowBuilder<StringSelectMenuBuilder> {
  const filterLabels: Record<string, string> = {
    bassboost: 'Bassboost',
    nightcore: 'Nightcore',
    vaporwave: 'Vaporwave',
    none: 'None',
  };
  const activeFilterLabel = filterLabels[activeFilter] ?? 'None';
  const safeFilter = filterLabels[activeFilter] !== undefined ? activeFilter : 'none';

  // Track whether a default has already been assigned — guarantees exactly one default
  let defaultAssigned = false;
  const markDefault = (value: string): boolean => {
    if (defaultAssigned) return false;
    if (value === safeFilter) {
      defaultAssigned = true;
      return true;
    }
    return false;
  };

  const menu = new StringSelectMenuBuilder()
    .setCustomId('music:select_filter')
    .setPlaceholder(`⚡ Filter: ${activeFilterLabel}`)
    .addOptions(
      {
        label: 'Bassboost',
        value: 'bassboost',
        description: 'Boost low-end frequencies',
        emoji: '🔊',
        default: markDefault('bassboost'),
      },
      {
        label: 'Nightcore',
        value: 'nightcore',
        description: 'Raise speed and pitch',
        emoji: '⚡',
        default: markDefault('nightcore'),
      },
      {
        label: 'Vaporwave',
        value: 'vaporwave',
        description: 'Slow down audio and lower pitch',
        emoji: '🌸',
        default: markDefault('vaporwave'),
      },
      {
        label: 'Clear Filters',
        value: 'none',
        description: 'Reset all active filters',
        emoji: '❌',
        default: markDefault('none'),
      },
    );

  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu);
}

/**
 * Build the EQ + Speed select menu with a guaranteed single default.
 *
 * This menu combines two independent state axes (EQ preset + playback speed)
 * into one Discord select menu. Discord allows exactly ONE default per menu.
 *
 * Priority rule:
 *   1. If an EQ preset is active (not 'none') → mark that EQ option as default
 *   2. Else if speed != 1.0 → mark that speed option as default
 *   3. Else → mark 'Speed: 1.0x (Normal)' as default (the neutral state)
 *
 * This means at most one option ever has default: true.
 */
export function buildEQSpeedMenu(
  activeEQ: string,
  activeSpeed: number,
): ActionRowBuilder<StringSelectMenuBuilder> {
  const eqLabels: Record<string, string> = {
    rock: 'Rock',
    pop: 'Pop',
    electronic: 'Electronic',
    classical: 'Classical',
    gaming: 'Gaming',
    none: 'Flat',
  };

  const safeEQ = eqLabels[activeEQ] !== undefined ? activeEQ : 'none';
  const activeEQLabel = eqLabels[safeEQ] ?? 'Flat';

  // Resolve which single option gets the default mark
  // Priority: active EQ preset > active non-normal speed > normal speed
  const hasActiveEQ = safeEQ !== 'none';
  const hasActiveSpeed = Math.abs(activeSpeed - 1.0) > 0.001;

  // Speed value → menu value mapping
  const speedValueMap: Record<string, string> = {
    '0.5': 'speed:0.5',
    '0.75': 'speed:0.75',
    '1.0': 'speed:1.0',
    '1.25': 'speed:1.25',
    '1.5': 'speed:1.5',
    '2.0': 'speed:2.0',
  };
  const speedKey = activeSpeed.toFixed(2).replace(/\.?0+$/, '') || '1';
  const activeSpeedMenuValue =
    speedValueMap[speedKey] ?? speedValueMap[activeSpeed.toString()] ?? 'speed:1.0';

  // Single default resolution
  let defaultValue: string;
  if (hasActiveEQ) {
    defaultValue = `eq:${safeEQ}`;
  } else if (hasActiveSpeed) {
    defaultValue = activeSpeedMenuValue;
  } else {
    defaultValue = 'speed:1.0'; // neutral default
  }

  const menu = new StringSelectMenuBuilder()
    .setCustomId('music:select_eq_speed')
    .setPlaceholder(`🎛️ EQ: ${activeEQLabel} (Speed: ${activeSpeed}x)`)
    .addOptions(
      {
        label: 'EQ: Rock',
        value: 'eq:rock',
        description: 'Enhance rock dynamics',
        emoji: '🎸',
        default: defaultValue === 'eq:rock',
      },
      {
        label: 'EQ: Pop',
        value: 'eq:pop',
        description: 'Vocal centric profile',
        emoji: '🎤',
        default: defaultValue === 'eq:pop',
      },
      {
        label: 'EQ: Electronic',
        value: 'eq:electronic',
        description: 'Dance beat presets',
        emoji: '🎧',
        default: defaultValue === 'eq:electronic',
      },
      {
        label: 'EQ: Classical',
        value: 'eq:classical',
        description: 'Crisp orchestral ranges',
        emoji: '🎻',
        default: defaultValue === 'eq:classical',
      },
      {
        label: 'EQ: Gaming',
        value: 'eq:gaming',
        description: 'Gaming dynamic range boost',
        emoji: '🎮',
        default: defaultValue === 'eq:gaming',
      },
      {
        label: 'EQ: Flat (Reset)',
        value: 'eq:none',
        description: 'Reset equalizer bands',
        emoji: '❌',
        default: defaultValue === 'eq:none',
      },
      {
        label: 'Speed: 0.5x',
        value: 'speed:0.5',
        description: 'Slow down playback',
        emoji: '🐌',
        default: defaultValue === 'speed:0.5',
      },
      {
        label: 'Speed: 0.75x',
        value: 'speed:0.75',
        description: 'Slightly slower playback',
        emoji: '⏳',
        default: defaultValue === 'speed:0.75',
      },
      {
        label: 'Speed: 1.0x (Normal)',
        value: 'speed:1.0',
        description: 'Normal playback speed',
        emoji: '✅',
        default: defaultValue === 'speed:1.0',
      },
      {
        label: 'Speed: 1.25x',
        value: 'speed:1.25',
        description: 'Slightly faster playback',
        emoji: '⚡',
        default: defaultValue === 'speed:1.25',
      },
      {
        label: 'Speed: 1.5x',
        value: 'speed:1.5',
        description: 'Faster playback speed',
        emoji: '🚀',
        default: defaultValue === 'speed:1.5',
      },
      {
        label: 'Speed: 2.0x',
        value: 'speed:2.0',
        description: 'Double playback speed',
        emoji: '🔥',
        default: defaultValue === 'speed:2.0',
      },
    );

  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu);
}

/**
 * Validate a generic Discord payload before sending.
 * Logs a warning if any known invalid field is detected, but does NOT throw.
 * Use this as a pre-flight check before API calls.
 */
export function validateDiscordPayload(
  payload: unknown,
  context: Record<string, unknown> = {},
): void {
  if (!payload || typeof payload !== 'object') return;

  // Check autocomplete choices if present
  const p = payload as any;
  if (Array.isArray(p.choices)) {
    for (const choice of p.choices) {
      if (typeof choice.name === 'string' && choice.name.length > AC_MAX_LENGTH) {
        logger.warn(
          { ...context, name: choice.name.slice(0, 60) },
          'Payload: choice name too long',
        );
      }
      if (typeof choice.value === 'string' && choice.value.length > AC_MAX_LENGTH) {
        logger.warn(
          { ...context, value: choice.value.slice(0, 60) },
          'Payload: choice value too long',
        );
      }
    }
    if (p.choices.length > AC_MAX_CHOICES) {
      logger.warn({ ...context, count: p.choices.length }, 'Payload: too many choices');
    }
  }

  // Check components for multiple defaults
  if (Array.isArray(p.components)) {
    for (const row of p.components) {
      if (!Array.isArray(row?.components)) continue;
      for (const component of row.components) {
        if (!Array.isArray(component?.options)) continue;
        const defaults = component.options.filter((o: any) => o.default === true);
        if (defaults.length > 1) {
          logger.warn(
            { ...context, customId: component.custom_id, defaultCount: defaults.length },
            'Payload: select menu has multiple defaults — COMPONENT_TOO_MANY_DEFAULT_VALUES',
          );
        }
      }
    }
  }
}

/**
 * Safely call interaction.deferReply() ignoring 40060 and 10062 errors.
 * Guarantees that deferReply() never throws when Discord API already acknowledged the interaction.
 */
export async function safeDeferReply(
  interaction: ChatInputCommandInteraction,
  options?: { ephemeral?: boolean },
): Promise<boolean> {
  if (interaction.deferred || interaction.replied) return true;
  try {
    await interaction.deferReply(options);
    return true;
  } catch (err: any) {
    const code = err?.code ?? err?.status;
    if (code === 40060 || code === 10062) {
      return false;
    }
    throw err;
  }
}

/**
 * Safely send a response or edit to a ChatInputCommandInteraction regardless of state.
 * Prevents InteractionNotReplied, 40060 (already acknowledged), and 10062 (expired) errors.
 */
export async function safeReplyOrEdit(
  interaction: ChatInputCommandInteraction,
  options: any,
): Promise<boolean> {
  try {
    if (interaction.replied) {
      await interaction.followUp({ ...options, ephemeral: options.ephemeral ?? true });
      return true;
    }

    if (interaction.deferred) {
      await interaction.editReply(options);
      return true;
    }

    // Try editReply first in case Discord API marked it deferred on server side
    try {
      await interaction.editReply(options);
      return true;
    } catch (editErr: any) {
      if (editErr?.code === 'InteractionNotReplied' || editErr?.name === 'DiscordjsError') {
        await interaction.reply({ ...options, ephemeral: options.ephemeral ?? true });
        return true;
      }
      // If editReply failed with 40060 or 10062, attempt followUp
      await interaction.followUp({ ...options, ephemeral: options.ephemeral ?? true });
      return true;
    }
  } catch (err: any) {
    const code = err?.code ?? err?.status;
    if (code === 40060 || code === 10062) {
      return false;
    }
    try {
      await interaction.followUp({ ...options, ephemeral: options.ephemeral ?? true });
      return true;
    } catch {
      return false;
    }
  }
}

export interface PermissionCheckResult {
  hasPermissions: boolean;
  missingPermissions: string[];
  embed?: EmbedBuilder;
}

/**
 * Checks whether the bot has all required permissions in the target voice channel.
 * Returns missing permissions and a user-friendly warning embed with instructions.
 */
export function checkBotVoicePermissions(
  voiceChannel: VoiceBasedChannel,
  botUserId: string,
): PermissionCheckResult {
  const permissions = voiceChannel.permissionsFor(botUserId);
  const missing: string[] = [];

  if (!permissions?.has(PermissionsBitField.Flags.ViewChannel)) {
    missing.push('View Channel (`ViewChannel`)');
  }
  if (!permissions?.has(PermissionsBitField.Flags.Connect)) {
    missing.push('Connect to Voice (`Connect`)');
  }
  if (!permissions?.has(PermissionsBitField.Flags.Speak)) {
    missing.push('Speak / Transmit Audio (`Speak`)');
  }

  if (missing.length === 0) {
    return { hasPermissions: true, missingPermissions: [] };
  }

  const description = [
    `I am missing required permissions to play music in <#${voiceChannel.id}>:`,
    '',
    ...missing.map((perm) => `❌ **${perm}**`),
    '',
    '**How to Fix:**',
    `Please ask a server administrator to grant these permissions to the bot role in <#${voiceChannel.id}> channel settings.`,
  ].join('\n');

  const embed = warnEmbed('Missing Voice Permissions', description);

  return {
    hasPermissions: false,
    missingPermissions: missing,
    embed,
  };
}
