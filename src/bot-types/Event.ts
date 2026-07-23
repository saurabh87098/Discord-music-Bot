import type { ClientEvents } from 'discord.js';

/**
 * The contract every event module must satisfy.
 *
 * @template K - The Discord.js ClientEvents key (e.g., 'ready', 'interactionCreate')
 *
 * @example
 * export const event: BotEvent<'ready'> = {
 *   name: 'ready',
 *   once: true,
 *   async execute(client) {
 *     console.log(`Logged in as ${client.user.tag}`);
 *   },
 * };
 */
export interface BotEvent<K extends keyof ClientEvents = keyof ClientEvents> {
  /** The Discord.js event name to listen on */
  name: K;

  /**
   * If true, uses `client.once()` (fires once then detaches).
   * Defaults to false (uses `client.on()`).
   */
  once?: boolean;

  /**
   * The event handler function.
   * Receives the same arguments Discord.js passes to the event listener.
   */
  execute(...args: ClientEvents[K]): Promise<void>;
}
