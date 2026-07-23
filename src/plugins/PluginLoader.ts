import fs from 'fs';
import path from 'path';

import type { Container } from '@container/Container.js';
import { TOKENS } from '@container/Container.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import type { Client } from 'discord.js';

const logger = LoggerFactory.getLogger('PluginLoader');

export interface PhoenixPlugin {
  name: string;
  version: string;
  description?: string;
  onLoad?: (container: Container) => void | Promise<void>;
  onUnload?: () => void | Promise<void>;
  commands?: any[];
  events?: { name: string; once?: boolean; execute: (...args: any[]) => any }[];
}

/**
 * PluginLoader — scans, imports, and hooks plugin modules from
 * the root /plugins directory at startup.
 */
export class PluginLoader {
  static async loadAll(container: Container): Promise<void> {
    const pluginsDir = path.join(process.cwd(), 'plugins');
    if (!fs.existsSync(pluginsDir)) {
      fs.mkdirSync(pluginsDir);
      logger.info('Created empty plugins directory');
      return;
    }

    const items = fs.readdirSync(pluginsDir);
    const client = container.resolve<Client>(TOKENS.DiscordClient);

    for (const item of items) {
      const pluginPath = path.join(pluginsDir, item);
      if (!fs.statSync(pluginPath).isDirectory()) continue;

      try {
        const entryFile = path.join(pluginPath, 'index.js');
        if (!fs.existsSync(entryFile)) {
          logger.warn({ pluginPath }, 'index.js not found in plugin folder');
          continue;
        }

        const mod = await import(`file://${entryFile}`);
        const plugin: PhoenixPlugin = mod.default || mod;

        logger.info({ name: plugin.name, version: plugin.version }, '🔌 Loading plugin');

        if (plugin.onLoad) {
          await plugin.onLoad(container);
        }

        // Auto-inject slash commands
        if (plugin.commands) {
          for (const cmd of plugin.commands) {
            client.commands.set(cmd.data.name, cmd);
            logger.info(
              { name: plugin.name, command: cmd.data.name },
              'Command registered by plugin',
            );
          }
        }

        // Auto-inject event handlers
        if (plugin.events) {
          for (const evt of plugin.events) {
            if (evt.once) {
              client.once(evt.name, evt.execute);
            } else {
              client.on(evt.name, evt.execute);
            }
            logger.info({ name: plugin.name, event: evt.name }, 'Event registered by plugin');
          }
        }

        logger.info({ name: plugin.name }, '🔌 Plugin loaded successfully');
      } catch (err) {
        logger.error({ err, folder: item }, 'Failed to load plugin');
      }
    }
  }
}
