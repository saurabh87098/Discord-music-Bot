import { readdir, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import type { BotEvent } from '@bot-types/Event.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import type { Client } from 'discord.js';

const logger = LoggerFactory.getLogger('EventHandler');

/**
 * EventHandler — discovers and registers all Discord.js event listeners.
 *
 * Event files are loaded dynamically from the src/events/ directory tree.
 * Any file exporting an `event` const that satisfies the BotEvent interface
 * is automatically registered on the Discord client.
 */
export class EventHandler {
  private readonly client: Client;
  private registeredCount = 0;

  constructor(client: Client) {
    this.client = client;
  }

  /**
   * Recursively discover and register all event files from the given directory.
   */
  async loadEvents(eventsDir: string): Promise<void> {
    const absoluteDir = resolve(eventsDir);
    logger.info({ dir: absoluteDir }, 'Loading events');

    const files = await this.getEventFiles(absoluteDir);

    for (const file of files) {
      try {
        const fileUrl = pathToFileURL(file).href;
        const module = (await import(fileUrl)) as { event?: BotEvent };

        if (!module.event) {
          logger.debug({ file }, 'Skipping — no event export');
          continue;
        }

        const event = module.event;

        if (event.once) {
          this.client.once(event.name, (...args) => {
            // eslint-disable-next-line @typescript-eslint/no-floating-promises
            event.execute(...args);
          });
        } else {
          this.client.on(event.name, (...args) => {
            // eslint-disable-next-line @typescript-eslint/no-floating-promises
            event.execute(...args);
          });
        }

        this.registeredCount++;
        logger.debug({ name: event.name, once: event.once ?? false, file }, 'Registered event');
      } catch (err) {
        logger.error({ err, file }, 'Failed to load event file');
      }
    }

    logger.info({ count: this.registeredCount }, 'Events registered');
  }

  /**
   * Recursively walk a directory and return all .ts/.js files.
   */
  private async getEventFiles(dir: string): Promise<string[]> {
    const files: string[] = [];
    const entries = await readdir(dir);

    for (const entry of entries) {
      const fullPath = join(dir, entry);
      const stats = await stat(fullPath);

      if (stats.isDirectory()) {
        const nested = await this.getEventFiles(fullPath);
        files.push(...nested);
      } else if ((entry.endsWith('.ts') || entry.endsWith('.js')) && !entry.startsWith('index')) {
        files.push(fullPath);
      }
    }

    return files;
  }
}
