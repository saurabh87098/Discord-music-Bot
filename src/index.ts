/**
 * Phoenix — Bootstrap Entry Point
 *
 * Startup sequence:
 * 1. Validate environment (fail-fast on missing vars)
 * 2. Connect to PostgreSQL via Prisma
 * 3. Connect to Redis
 * 4. Wire the DI container
 * 5. Load commands and events
 * 6. Log into Discord
 * 7. Register graceful shutdown handlers
 */

import 'dotenv/config';
// Must be first import — validates env before anything else runs
import './bot-types/Augmentations.js';

import { env } from '@config/env.js';
import { Container, TOKENS } from '@container/Container.js';
import { CommandHandler } from '@handlers/CommandHandler.js';
import { EventHandler } from '@handlers/EventHandler.js';
import { setContainer } from '@events/interaction/interactionCreate.js';
import { setContainer as setVoiceStateContainer } from '@events/guild/voiceStateUpdate.js';
import { setGuildService as setGuildServiceForCreate } from '@events/guild/guildCreate.js';
import { setGuildService as setGuildServiceForDelete } from '@events/guild/guildDelete.js';
import {
  getRedisClient,
  disconnectRedis,
  CacheService,
} from '@infrastructure/cache/RedisClient.js';
import { getPrismaClient, disconnectPrisma } from '@infrastructure/database/PrismaClient.js';
import { LoggerFactory, rootLogger } from '@infrastructure/logger/Logger.js';
import { ErrorHandler } from '@middleware/ErrorHandler.js';
import { initLavaManager, type LavalinkManager } from '@music/LavaManager.js';
import { MusicService } from '@music/MusicService.js';
import { PlayerEventHandler } from '@music/PlayerEventHandler.js';
import { QueueService } from '@music/QueueService.js';
import { SearchService } from '@music/SearchService.js';
import { type PrismaClient } from '@prisma/client';
import { GuildRepository } from '@repositories/GuildRepository.js';
import { UserRepository } from '@repositories/UserRepository.js';
import { GuildService } from '@services/GuildService.js';
import { HistoryService } from '@services/HistoryService.js';
import { LyricsService } from '@services/LyricsService.js';
import { PlaylistService } from '@services/PlaylistService.js';
import { RecommendationService } from '@services/RecommendationService.js';
import { StatsService } from '@services/StatsService.js';
import { UserService } from '@services/UserService.js';
import { Collection, GatewayIntentBits, Partials, Client } from 'discord.js';
import { fileURLToPath } from 'node:url';

import { APIServer } from './api/Server.js';
import { PluginLoader } from './plugins/PluginLoader.js';

const logger = LoggerFactory.getLogger('Bootstrap');

// ── Bootstrap ─────────────────────────────────────────────────────────────────

async function bootstrap(): Promise<void> {
  logger.info('🔥 Starting Phoenix...');

  // ── 1. Database connection ──────────────────────────────────────────────
  logger.info('Connecting to PostgreSQL...');
  const prisma = getPrismaClient();
  await prisma.$connect();
  logger.info('PostgreSQL connected');

  // ── 2. Redis connection ─────────────────────────────────────────────────
  logger.info('Connecting to Redis...');
  const redis = getRedisClient();
  await redis.connect();
  logger.info('Redis connected');

  // ── 3. Build DI container ───────────────────────────────────────────────
  logger.info('Wiring dependency injection container...');
  const container = new Container();

  // Infrastructure
  container.registerInstance(TOKENS.PrismaClient, prisma);
  container.registerInstance(TOKENS.RedisClient, redis);
  container.register(TOKENS.CacheService, () => new CacheService());

  // Repositories
  container.register(TOKENS.GuildRepository, () => new GuildRepository(prisma));
  container.register(TOKENS.UserRepository, () => new UserRepository(prisma));

  // Services
  container.register(
    TOKENS.GuildService,
    (c) => new GuildService(c.resolve<GuildRepository>(TOKENS.GuildRepository)),
  );
  container.register(
    TOKENS.UserService,
    (c) => new UserService(c.resolve<UserRepository>(TOKENS.UserRepository)),
  );

  // Music Services
  container.register(TOKENS.QueueService, () => new QueueService());
  container.register(
    TOKENS.SearchService,
    (c) => new SearchService(c.resolve<LavalinkManager>(TOKENS.LavaManager)),
  );
  container.register(
    TOKENS.PlaylistService,
    (c) =>
      new PlaylistService(
        c.resolve<PrismaClient>(TOKENS.PrismaClient),
        c.resolve<SearchService>(TOKENS.SearchService),
      ),
  );
  container.register(
    TOKENS.HistoryService,
    (c) => new HistoryService(c.resolve<PrismaClient>(TOKENS.PrismaClient)),
  );
  container.register(TOKENS.LyricsService, () => new LyricsService());
  container.register(
    TOKENS.RecommendationService,
    (c) =>
      new RecommendationService(
        c.resolve<LavalinkManager>(TOKENS.LavaManager),
        c.resolve<HistoryService>(TOKENS.HistoryService),
      ),
  );
  container.register(
    TOKENS.StatsService,
    (c) => new StatsService(c.resolve<PrismaClient>(TOKENS.PrismaClient)),
  );
  container.register(
    TOKENS.MusicService,
    (c) =>
      new MusicService(
        c.resolve<LavalinkManager>(TOKENS.LavaManager),
        c.resolve<SearchService>(TOKENS.SearchService),
        c.resolve<QueueService>(TOKENS.QueueService),
        c.resolve<Client>(TOKENS.DiscordClient),
      ),
  );

  logger.info('DI container ready');

  // ── 4. Create Discord client ────────────────────────────────────────────
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildVoiceStates,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
    ],
    partials: [Partials.Channel, Partials.Message],
  });

  container.registerInstance(TOKENS.DiscordClient, client);

  // Attach commands collection to client
  client.commands = new Collection();

  // ── 5. Load commands ────────────────────────────────────────────────────
  const commandHandler = new CommandHandler(container);
  await commandHandler.loadCommands(fileURLToPath(new URL('./commands', import.meta.url)));

  // Copy commands to client collection for event access
  for (const [name, cmd] of commandHandler.getCommands()) {
    client.commands.set(name, cmd);
  }

  // ── 6. Inject services into events (module-level singletons) ───────────
  const guildService = container.resolve<GuildService>(TOKENS.GuildService);
  setContainer(container);
  setVoiceStateContainer(container);
  setGuildServiceForCreate(guildService);
  setGuildServiceForDelete(guildService);

  // ── 7. Load events ──────────────────────────────────────────────────────
  const eventHandler = new EventHandler(client);
  await eventHandler.loadEvents(fileURLToPath(new URL('./events', import.meta.url)));

  // ── 7.5. Load dynamic plugins ───────────────────────────────────────────
  await PluginLoader.loadAll(container);

  // ── 8. Login to Discord ─────────────────────────────────────────────────
  logger.info('Logging into Discord...');
  await client.login(env.DISCORD_TOKEN);

  // ── 8.5. Initialize Lavalink Manager ────────────────────────────────────
  logger.info('Initializing Lavalink Manager...');
  const lava = initLavaManager(client);
  container.registerInstance(TOKENS.LavaManager, lava);

  // Attach Lavalink player event handlers
  PlayerEventHandler.attach(
    lava,
    client,
    container.resolve<QueueService>(TOKENS.QueueService),
    container.resolve<HistoryService>(TOKENS.HistoryService),
    container.resolve<MusicService>(TOKENS.MusicService),
    container.resolve<StatsService>(TOKENS.StatsService),
  );

  // CRITICAL: Open WebSocket connection to Lavalink node(s)
  // Must be called AFTER client.login() so client.user.id is available
  await lava.init({ id: client.user!.id, username: client.user!.username });
  logger.info('Lavalink node(s) connected');

  // ── 8.6. Start REST & WebSocket Server ──────────────────────────────────
  const isShardZero = !client.shard || client.shard.ids.includes(0);
  if (isShardZero) {
    const apiServer = new APIServer(container);
    apiServer.start(parseInt(env.PORT || '3000', 10));
  } else {
    logger.info('API server disabled for this shard (only runs on Shard 0)');
  }

  // ── 9. Graceful shutdown ────────────────────────────────────────────────
  registerShutdownHandlers(client);
}

// ── Shutdown ──────────────────────────────────────────────────────────────────

function registerShutdownHandlers(client: Client): void {
  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutdown signal received — gracefully stopping Phoenix');

    try {
      client.destroy();
      logger.info('Discord client destroyed');

      await disconnectPrisma();
      await disconnectRedis();

      logger.info('Phoenix shutdown complete. Goodbye! 👋');
      process.exit(0);
    } catch (err) {
      logger.error({ err }, 'Error during shutdown');
      process.exit(1);
    }
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  process.on('unhandledRejection', (reason: unknown) => {
    logger.error({ reason }, 'Unhandled promise rejection');
    if (ErrorHandler.isCrashWorthy(reason)) {
      logger.fatal('Crash-worthy error detected — exiting');
      process.exit(1);
    }
  });

  process.on('uncaughtException', (error: Error) => {
    logger.fatal({ err: error }, 'Uncaught exception — exiting');
    process.exit(1);
  });
}

// ── Run ───────────────────────────────────────────────────────────────────────

bootstrap().catch((error: unknown) => {
  rootLogger.fatal({ err: error }, 'Failed to start Phoenix');
  process.exit(1);
});
