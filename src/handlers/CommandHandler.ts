import { readdir, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import type { SlashCommand } from '@bot-types/Command.js';
import type { Container } from '@container/Container.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import { Collection } from 'discord.js';

const logger = LoggerFactory.getLogger('CommandHandler');

/**
 * CommandHandler — discovers, loads, and dispatches slash commands.
 *
 * Commands are loaded dynamically from the src/commands/ directory tree.
 * Any file named anything other than index.ts and exporting a `command`
 * const is automatically registered.
 *
 * This eliminates the need to manually import commands — drop a file in the
 * right folder and it's live on next restart.
 */
export class CommandHandler {
  private readonly commands = new Collection<string, SlashCommand>();
  private readonly container: Container;

  constructor(container: Container) {
    this.container = container;
  }

  /**
   * Recursively discover and load all command files from the given directory.
   */
  async loadCommands(commandsDir: string): Promise<void> {
    const absoluteDir = resolve(commandsDir);
    logger.info({ dir: absoluteDir }, 'Loading slash commands');

    const files = await this.getCommandFiles(absoluteDir);

    for (const file of files) {
      try {
        const fileUrl = pathToFileURL(file).href;
        // Dynamic import — module must export a `command` named export
        const module = (await import(fileUrl)) as { command?: SlashCommand };

        if (!module.command) {
          logger.debug({ file }, 'Skipping — no command export');
          continue;
        }

        const command = module.command;
        const name = command.data.name;

        if (this.commands.has(name)) {
          logger.warn({ name, file }, 'Duplicate command name — skipping');
          continue;
        }

        this.commands.set(name, command);
        logger.debug({ name, file }, 'Loaded command');
      } catch (err) {
        logger.error({ err, file }, 'Failed to load command file');
      }
    }

    logger.info({ count: this.commands.size }, 'Slash commands loaded');
  }

  /**
   * Get the loaded commands collection.
   */
  getCommands(): Collection<string, SlashCommand> {
    return this.commands;
  }

  /**
   * Get a single command by name.
   */
  getCommand(name: string): SlashCommand | undefined {
    return this.commands.get(name);
  }

  /**
   * Recursively walk a directory and return all .ts/.js files,
   * excluding index files.
   */
  private async getCommandFiles(dir: string): Promise<string[]> {
    const files: string[] = [];
    const entries = await readdir(dir);

    for (const entry of entries) {
      const fullPath = join(dir, entry);
      const stats = await stat(fullPath);

      if (stats.isDirectory()) {
        const nested = await this.getCommandFiles(fullPath);
        files.push(...nested);
      } else if ((entry.endsWith('.ts') || entry.endsWith('.js')) && !entry.startsWith('index')) {
        files.push(fullPath);
      }
    }

    return files;
  }
}
