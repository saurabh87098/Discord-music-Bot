/**
 * Discord.js module augmentations.
 * Extends the Client class with custom properties available
 * throughout the application.
 */

import type { Collection } from 'discord.js';

import type { SlashCommand } from './Command.js';

declare module 'discord.js' {
  interface Client {
    /** Registry of all loaded slash commands, keyed by command name */
    commands: Collection<string, SlashCommand>;
  }
}
