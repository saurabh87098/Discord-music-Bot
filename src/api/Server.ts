import http from 'http';

import { TOKENS } from '@container/Container.js';
import type { Container } from '@container/Container.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import type { MusicService } from '@music/MusicService.js';
import type { PrismaClient } from '@prisma/client';
import type { StatsService } from '@services/StatsService.js';
import cors from 'cors';
import type { Client } from 'discord.js';
import express from 'express';
import type { LavalinkManager } from 'lavalink-client';
import promClient from 'prom-client';
import { Server as SocketIOServer } from 'socket.io';

const logger = LoggerFactory.getLogger('APIServer');

export class APIServer {
  private readonly app = express();
  private readonly server = http.createServer(this.app);
  private io!: SocketIOServer;

  constructor(private readonly container: Container) {
    this.setupMiddleware();
    this.setupRoutes();
    this.setupWebSockets();
  }

  private setupMiddleware(): void {
    this.app.use(cors());
    this.app.use(express.json());
  }

  private setupRoutes(): void {
    const prisma = this.container.resolve<PrismaClient>(TOKENS.PrismaClient);
    const musicService = this.container.resolve<MusicService>(TOKENS.MusicService);
    const statsService = this.container.resolve<StatsService>(TOKENS.StatsService);
    const discordClient = this.container.resolve<Client>(TOKENS.DiscordClient);

    // Prometheus Metrics endpoint
    promClient.collectDefaultMetrics();

    const activePlayersGauge = new promClient.Gauge({
      name: 'phoenix_active_players',
      help: 'Number of active guild music players',
    });

    this.app.get('/metrics', async (req, res) => {
      try {
        const lava = this.container.resolve<LavalinkManager>(TOKENS.LavaManager);
        activePlayersGauge.set(lava.players.size);

        res.set('Content-Type', promClient.register.contentType);
        res.end(await promClient.register.metrics());
      } catch (err: any) {
        res.status(500).end(err.message);
      }
    });

    // Health endpoint
    this.app.get('/api/v1/health', (req, res) => {
      res.json({
        status: 'healthy',
        uptime: process.uptime(),
        memory: process.memoryUsage(),
      });
    });

    // Guild Settings Endpoint
    this.app.get('/api/v1/guilds/:guildId/settings', async (req, res) => {
      const { guildId } = req.params;
      try {
        let settings = await prisma.guildSettings.findUnique({
          where: { guildId },
        });

        if (!settings) {
          settings = await prisma.guildSettings.create({
            data: { guildId },
          });
        }

        res.json(settings);
      } catch (err: any) {
        res.status(500).json({ error: err.message });
      }
    });

    this.app.post('/api/v1/guilds/:guildId/settings', async (req, res) => {
      const { guildId } = req.params;
      const data = req.body;
      try {
        const settings = await prisma.guildSettings.upsert({
          where: { guildId },
          create: { guildId, ...data },
          update: data,
        });

        res.json(settings);
      } catch (err: any) {
        res.status(500).json({ error: err.message });
      }
    });

    // Active Player Endpoint
    this.app.get('/api/v1/guilds/:guildId/player', async (req, res) => {
      const { guildId } = req.params;
      const player = musicService.getPlayerOrNull(guildId);

      if (!player) {
        res.status(404).json({ error: 'No active player for this guild' });
        return;
      }

      res.json({
        guildId: player.guildId,
        playing: player.playing,
        paused: player.paused,
        volume: player.volume,
        voiceChannelId: player.voiceChannelId,
        textChannelId: player.textChannelId,
        current: player.queue.current
          ? {
              title: player.queue.current.info.title,
              author: player.queue.current.info.author,
              duration: player.queue.current.info.duration,
              uri: player.queue.current.info.uri,
            }
          : null,
      });
    });

    // Queue Endpoint
    this.app.get('/api/v1/guilds/:guildId/queue', (req, res) => {
      const { guildId } = req.params;
      const player = musicService.getPlayerOrNull(guildId);

      if (!player) {
        res.status(404).json({ error: 'No active player for this guild' });
        return;
      }

      res.json({
        current: player.queue.current,
        tracks: player.queue.tracks,
      });
    });

    // User Profile & Stats Endpoint
    this.app.get('/api/v1/users/:userId/stats', async (req, res) => {
      const { userId } = req.params;
      try {
        const stats = await statsService.getUserStats(userId);
        res.json(stats);
      } catch (err: any) {
        res.status(500).json({ error: err.message });
      }
    });

    // Global Leaderboard
    this.app.get('/api/v1/leaderboard', async (req, res) => {
      const timeframe = (req.query.timeframe as 'day' | 'week' | 'month' | 'all') || 'all';
      try {
        const listeners = await statsService.getTopListenersLeaderboard(timeframe);
        const songs = await statsService.getTopSongsLeaderboard(timeframe);
        res.json({ timeframe, listeners, songs });
      } catch (err: any) {
        res.status(500).json({ error: err.message });
      }
    });
  }

  private setupWebSockets(): void {
    this.io = new SocketIOServer(this.server, {
      cors: {
        origin: '*',
      },
    });

    this.io.on('connection', (socket) => {
      logger.info({ socketId: socket.id }, 'Dashboard client connected via WebSockets');

      socket.on('join_guild', (guildId: string) => {
        socket.join(guildId);
        logger.debug({ socketId: socket.id, guildId }, 'Joined guild websocket room');
      });

      socket.on('leave_guild', (guildId: string) => {
        socket.leave(guildId);
        logger.debug({ socketId: socket.id, guildId }, 'Left guild websocket room');
      });

      socket.on('disconnect', () => {
        logger.info({ socketId: socket.id }, 'Dashboard client disconnected');
      });
    });

    // Hook Lavalink manager state updates for live websocket broadcasts
    const lava = this.container.resolve<LavalinkManager>(TOKENS.LavaManager);

    lava.on('trackStart', (player, track) => {
      this.io.to(player.guildId).emit('track_start', {
        guildId: player.guildId,
        track,
      });
    });

    lava.on('trackEnd', (player, track) => {
      this.io.to(player.guildId).emit('track_end', {
        guildId: player.guildId,
        track,
      });
    });

    lava.on('playerDisconnect', (player) => {
      this.io.to(player.guildId).emit('player_destroyed', {
        guildId: player.guildId,
      });
    });
  }

  /** Start the HTTP and Socket server — retries next port on conflict */
  start(port = 3000): void {
    const tryListen = (p: number, attemptsLeft: number): void => {
      this.server.listen(p, () => {
        logger.info({ port: p }, '🚀 Web API & WebSockets Server running');
      });

      this.server.once('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE') {
          if (attemptsLeft > 0) {
            logger.warn({ port: p }, `Port ${p} in use — trying ${p + 1}`);
            this.server.close(() => tryListen(p + 1, attemptsLeft - 1));
          } else {
            logger.error('Could not find a free port for the API server. Continuing without it.');
          }
        } else {
          logger.error({ err }, 'API server error');
        }
      });
    };

    tryListen(port, 3);
  }
}
