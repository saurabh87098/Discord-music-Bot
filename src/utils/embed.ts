import { EmbedBuilder, type ColorResolvable } from 'discord.js';

// ── Phoenix Brand Colors ──────────────────────────────────────────────────────

export const COLORS = {
  primary: 0x5865f2 as ColorResolvable, // Blurple (Discord brand)
  success: 0x57f287 as ColorResolvable, // Green
  warning: 0xfee75c as ColorResolvable, // Yellow
  danger: 0xed4245 as ColorResolvable, // Red
  info: 0x5865f2 as ColorResolvable, // Indigo
  music: 0xff6b6b as ColorResolvable, // Coral (Phoenix brand)
  dark: 0x2b2d31 as ColorResolvable, // Discord dark
} as const;

// ── Embed Builder Helpers ─────────────────────────────────────────────────────

/**
 * Create a styled Phoenix embed with consistent branding.
 *
 * @example
 * const embed = createEmbed('primary')
 *   .setTitle('Now Playing')
 *   .setDescription('🎵 Bohemian Rhapsody');
 */
export function createEmbed(
  color: keyof typeof COLORS = 'primary',
  withTimestamp = true,
): EmbedBuilder {
  const embed = new EmbedBuilder().setColor(COLORS[color]);
  if (withTimestamp) embed.setTimestamp();
  return embed;
}

/** Pre-built success embed */
export function successEmbed(title: string, description?: string): EmbedBuilder {
  return createEmbed('success')
    .setTitle(`✅ ${title}`)
    .setDescription(description ?? null);
}

/** Pre-built error embed */
export function errorEmbed(title: string, description?: string): EmbedBuilder {
  return createEmbed('danger')
    .setTitle(`❌ ${title}`)
    .setDescription(description ?? null);
}

/** Pre-built warning embed */
export function warnEmbed(title: string, description?: string): EmbedBuilder {
  return createEmbed('warning')
    .setTitle(`⚠️ ${title}`)
    .setDescription(description ?? null);
}

/** Pre-built info embed */
export function infoEmbed(title: string, description?: string): EmbedBuilder {
  return createEmbed('info')
    .setTitle(`ℹ️ ${title}`)
    .setDescription(description ?? null);
}

/** Pre-built music embed (Phoenix brand color) */
export function musicEmbed(title: string, description?: string): EmbedBuilder {
  return createEmbed('music')
    .setTitle(`🎵 ${title}`)
    .setDescription(description ?? null);
}

/** Loading / thinking embed */
export function loadingEmbed(message = 'Loading...'): EmbedBuilder {
  return createEmbed('dark', false).setDescription(`<a:loading:1> ${message}`);
}
