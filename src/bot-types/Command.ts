import type { Container } from '@container/Container.js';
import type {
  AutocompleteInteraction,
  ChatInputCommandInteraction,
  SlashCommandBuilder,
  SlashCommandOptionsOnlyBuilder,
  SlashCommandSubcommandsOnlyBuilder,
} from 'discord.js';

/**
 * Builder types that Discord.js slash command definitions can produce.
 */
export type AnySlashCommandBuilder =
  | SlashCommandBuilder
  | SlashCommandOptionsOnlyBuilder
  | SlashCommandSubcommandsOnlyBuilder
  | Omit<SlashCommandBuilder, 'addSubcommand' | 'addSubcommandGroup'>;

/**
 * The contract every slash command module must satisfy.
 *
 * @example
 * export const command: SlashCommand = {
 *   data: new SlashCommandBuilder().setName('ping').setDescription('Ping!'),
 *   async execute(interaction, container) {
 *     await interaction.reply('Pong!');
 *   },
 * };
 */
export interface SlashCommand {
  /** The slash command builder definition (name, description, options) */
  data: AnySlashCommandBuilder;

  /**
   * Main execution handler.
   * Receives the validated ChatInputCommandInteraction and the DI container.
   * Must reply or defer within Discord's 3-second acknowledgement window.
   */
  execute(interaction: ChatInputCommandInteraction, container: Container): Promise<void>;

  /**
   * Optional autocomplete handler for options marked with .setAutocomplete(true).
   */
  autocomplete?(interaction: AutocompleteInteraction, container: Container): Promise<void>;

  /** Metadata for categorisation and help text generation */
  meta?: {
    category?: string;
    cooldown?: number; // seconds
    guildOnly?: boolean;
    ownerOnly?: boolean;
  };
}
