import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import type { PrismaClient } from '@prisma/client';

const logger = LoggerFactory.getLogger('BackupSystem');

export class BackupSystem {
  private static readonly backupsDir = path.join(process.cwd(), 'backups');

  /**
   * Generates a compressed JSON backup of key database models.
   */
  static async createBackup(prisma: PrismaClient): Promise<string> {
    try {
      if (!fs.existsSync(this.backupsDir)) {
        fs.mkdirSync(this.backupsDir);
      }

      logger.info('Starting database backup creation...');

      // Fetch all dynamic data from PostgreSQL
      const guildSettings = await prisma.guildSettings.findMany();
      const playlists = await prisma.playlist.findMany();
      const favorites = await prisma.userFavorite.findMany();
      const eqPresets = await prisma.equalizerPreset.findMany();
      const premium = await prisma.premiumSubscription.findMany();
      const history = await prisma.listeningHistory.findMany({
        take: 5000, // Cap history items to avoid massive file sizes in standard backups
        orderBy: { playedAt: 'desc' },
      });

      const backupData = {
        version: '1.0.0',
        timestamp: Date.now(),
        data: {
          guildSettings,
          playlists,
          favorites,
          eqPresets,
          premium,
          history,
        },
      };

      const rawJson = JSON.stringify(backupData, null, 2);
      const compressed = zlib.gzipSync(rawJson);

      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const filename = `backup-${timestamp}.json.gz`;
      const fullPath = path.join(this.backupsDir, filename);

      fs.writeFileSync(fullPath, compressed);
      logger.info({ filename, sizeBytes: compressed.length }, '✔ Backup created successfully');
      return filename;
    } catch (err) {
      logger.error({ err }, 'Failed to create database backup');
      throw err;
    }
  }

  /**
   * Restores a backup file by name.
   */
  static async restoreBackup(prisma: PrismaClient, filename: string): Promise<void> {
    try {
      const fullPath = path.join(this.backupsDir, filename);
      if (!fs.existsSync(fullPath)) {
        throw new Error(`Backup file '${filename}' does not exist.`);
      }

      logger.warn({ filename }, 'Restoring database from backup file...');

      const compressed = fs.readFileSync(fullPath);
      const rawJson = zlib.gunzipSync(compressed).toString('utf-8');
      const backup = JSON.parse(rawJson);

      // Simple structure validation
      if (!backup.version || !backup.data) {
        throw new Error('Invalid backup file structure.');
      }

      const { guildSettings, playlists, favorites, eqPresets, premium } = backup.data;

      // Restore models using database transactions
      await prisma.$transaction(async (tx) => {
        // 1. Guild Settings
        if (guildSettings && guildSettings.length > 0) {
          logger.info(`Restoring ${guildSettings.length} guild settings...`);
          for (const s of guildSettings) {
            await tx.guildSettings.upsert({
              where: { guildId: s.guildId },
              create: s,
              update: s,
            });
          }
        }

        // 2. Playlists
        if (playlists && playlists.length > 0) {
          logger.info(`Restoring ${playlists.length} playlists...`);
          for (const p of playlists) {
            await tx.playlist.upsert({
              where: { id: p.id },
              create: p,
              update: p,
            });
          }
        }

        // 3. User Favorites
        if (favorites && favorites.length > 0) {
          logger.info(`Restoring ${favorites.length} user favorites...`);
          for (const f of favorites) {
            await tx.userFavorite.upsert({
              where: { id: f.id },
              create: f,
              update: f,
            });
          }
        }

        // 4. Equalizer Presets
        if (eqPresets && eqPresets.length > 0) {
          logger.info(`Restoring ${eqPresets.length} EQ presets...`);
          for (const eq of eqPresets) {
            await tx.equalizerPreset.upsert({
              where: { userId_name: { userId: eq.userId, name: eq.name } },
              create: eq,
              update: eq,
            });
          }
        }

        // 5. Premium
        if (premium && premium.length > 0) {
          logger.info(`Restoring ${premium.length} premium subscriptions...`);
          for (const pr of premium) {
            await tx.premiumSubscription.upsert({
              where: { targetId: pr.targetId },
              create: pr,
              update: pr,
            });
          }
        }
      });

      logger.info('✔ Database restoration completed successfully');
    } catch (err) {
      logger.error({ err, filename }, 'Failed to restore database from backup');
      throw err;
    }
  }

  /**
   * Verification check on a backup archive.
   */
  static verifyBackup(filename: string): boolean {
    try {
      const fullPath = path.join(this.backupsDir, filename);
      if (!fs.existsSync(fullPath)) return false;

      const compressed = fs.readFileSync(fullPath);
      const rawJson = zlib.gunzipSync(compressed).toString('utf-8');
      const backup = JSON.parse(rawJson);

      return typeof backup.version === 'string' && typeof backup.data === 'object';
    } catch {
      return false;
    }
  }
}
