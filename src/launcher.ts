import 'dotenv/config';

import { env } from '@config/env.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import { ShardingManager } from 'discord.js';

const logger = LoggerFactory.getLogger('ShardLauncher');

const totalShards = env.SHARD_COUNT ? parseInt(env.SHARD_COUNT as any, 10) : 'auto';

const manager = new ShardingManager('./dist/index.js', {
  token: env.DISCORD_TOKEN,
  totalShards: totalShards,
  respawn: true,
});

manager.on('shardCreate', (shard) => {
  logger.info({ shardId: shard.id }, '🚀 Shard spawned');

  shard.on('spawn', (child: any) => {
    child.stdout?.on('data', (chunk: Buffer) => {
      process.stdout.write(`[Shard ${shard.id}] ${chunk.toString()}`);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      process.stderr.write(`[Shard ${shard.id} ERR] ${chunk.toString()}`);
    });
  });

  shard.on('disconnect', () => {
    logger.warn({ shardId: shard.id }, 'Shard disconnected from Discord Gateway');
  });

  shard.on('reconnecting', () => {
    logger.info({ shardId: shard.id }, 'Shard reconnecting to gateway...');
  });

  shard.on('death', (process: any) => {
    logger.error(
      { shardId: shard.id, pid: process.pid, exitCode: process.exitCode },
      '💥 Shard process died. Respawning...',
    );
  });
});

logger.info({ totalShards }, 'Starting ShardingManager...');
manager
  .spawn({ timeout: 300_000 })
  .then((shards) => {
    logger.info({ count: shards.size }, '⭐ All shards successfully initialized and launched');
  })
  .catch((err) => {
    logger.error({ err }, 'Failed to bootstrap shards');
    process.exit(1);
  });
