import { AppError, StateError, PermissionError, ValidationError } from '@domain/errors/AppError.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import { type QueueService, type ActiveMessageState } from '@music/QueueService.js';
import type { SearchSource, SearchService } from '@music/SearchService.js';
import { MusicEmbeds } from '@music/utils/MusicEmbeds.js';
import type {
  ChatInputCommandInteraction,
  GuildMember,
  VoiceBasedChannel,
  Client,
} from 'discord.js';
import type { LavalinkManager, Player, Track } from 'lavalink-client';

const logger = LoggerFactory.getLogger('MusicService');

export interface PlayResult {
  type: 'queued' | 'playing' | 'playlist';
  track?: Track;
  tracksAdded?: number;
  playlistName?: string;
}

/**
 * MusicService — high-level orchestrator for all music operations.
 *
 * Bridges Discord interactions → Lavalink player actions.
 * Each method is designed to be called directly from a slash command handler.
 */
export class MusicService {
  private readonly logger = LoggerFactory.getLogger('MusicService');

  async setActiveMessage(
    guildId: string,
    channelId: string,
    messageId: string,
    trackUri: string,
    playbackSessionId: string,
  ): Promise<void> {
    await this.queueService.saveActiveMessage(guildId, {
      channelId,
      messageId,
      trackUri,
      playbackSessionId,
    });
  }

  async getActiveMessage(guildId: string): Promise<ActiveMessageState | null> {
    return this.queueService.getActiveMessage(guildId);
  }

  async deleteActiveMessage(guildId: string): Promise<void> {
    await this.queueService.deleteActiveMessage(guildId);
  }

  constructor(
    private readonly lava: LavalinkManager,
    private readonly searchService: SearchService,
    private readonly queueService: QueueService,
    private readonly client: Client,
  ) {}

  // ── Internal helpers ──────────────────────────────────────────────────────

  public async updateActiveMessage(guildId: string): Promise<void> {
    const active = await this.getActiveMessage(guildId);
    if (!active) return;

    const player = this.getPlayerOrNull(guildId);
    if (!player || !player.queue.current) return;

    try {
      const channel = this.client.channels.cache.get(active.channelId) as any;
      if (!channel?.isTextBased()) return;

      const message = await channel.messages.fetch(active.messageId).catch(() => null);
      if (!message) return;

      const updatedEmbed = MusicEmbeds.nowPlaying(player.queue.current, player, this.client);
      const updatedButtons = MusicEmbeds.controlPanel(player);
      const updatedMenus = MusicEmbeds.controlMenus(player);

      await message
        .edit({
          embeds: [updatedEmbed],
          components: [...updatedButtons, ...updatedMenus],
        })
        .catch(() => null);
    } catch (err) {
      this.logger.warn({ err, guildId }, 'Failed to update active Now Playing message');
    }
  }

  private getPlayer(guildId: string): Player {
    const player = this.lava.getPlayer(guildId);
    if (!player) throw new StateError('I am not currently playing anything in this server.');
    return player;
  }

  private getUserVoiceChannel(interaction: ChatInputCommandInteraction): VoiceBasedChannel {
    const member = interaction.member as GuildMember;
    const vc = member.voice.channel;
    if (!vc) throw new PermissionError('You must be in a voice channel to use music commands.');
    return vc;
  }

  private async getOrCreatePlayer(
    guildId: string,
    voiceChannelId: string,
    textChannelId: string,
  ): Promise<Player> {
    let player = this.lava.getPlayer(guildId);

    if (!player) {
      player = await this.lava.createPlayer({
        guildId,
        voiceChannelId,
        textChannelId,
        selfDeaf: true,
        selfMute: false,
        volume: await this.queueService.getVolume(guildId),
      });
      await player.connect();
      this.logger.info({ guildId, voiceChannelId }, 'Created and connected new player');
    } else if (player.voiceChannelId !== voiceChannelId) {
      // Move to the user's channel
      player.voiceChannelId = voiceChannelId;
      await player.connect();
    }

    // Always update the text channel so "now playing" messages go to the right place
    player.textChannelId = textChannelId;
    await this.queueService.saveTextChannel(guildId, textChannelId);

    return player;
  }

  // ── Play ──────────────────────────────────────────────────────────────────

  /**
   * Search for and enqueue track(s), then start playback if idle.
   */
  async play(
    interaction: ChatInputCommandInteraction,
    query: string,
    source?: SearchSource,
  ): Promise<PlayResult> {
    if (!interaction.guildId)
      throw new AppError('This command must be used in a server.', 'GUILD_ONLY');

    this.logger.debug(
      { guildId: interaction.guildId, query, source },
      'play() called — resolving voice channel',
    );

    const vc = this.getUserVoiceChannel(interaction);
    const player = await this.getOrCreatePlayer(interaction.guildId, vc.id, interaction.channelId);

    this.logger.debug(
      {
        guildId: interaction.guildId,
        voiceChannelId: vc.id,
        nodeId: player.node?.id,
        nodeConnected: player.node?.connected,
        queueDepthBefore: player.queue.tracks.length,
        isPlaying: player.playing,
        isPaused: player.paused,
      },
      'play() — player ready, starting search',
    );

    const result = await this.searchService.search(query, interaction.user, source);

    const tracks =
      result.type === 'track' || result.type === 'search' ? [result.tracks[0]!] : result.tracks;

    if (tracks.length === 0) throw new AppError('No playable tracks were found.', 'NO_RESULTS');

    this.logger.debug(
      {
        guildId: interaction.guildId,
        loadType: result.type,
        tracksToAdd: tracks.length,
        firstTrackTitle: tracks[0]?.info?.title,
        firstTrackUri: tracks[0]?.info?.uri,
        firstTrackSource: tracks[0]?.info?.sourceName,
      },
      'play() — tracks resolved, adding to queue',
    );

    // Add to built-in Lavalink queue
    await player.queue.add(tracks);

    const wasIdle = !player.playing && !player.paused;

    if (wasIdle) {
      this.logger.debug(
        { guildId: interaction.guildId },
        'play() — player was idle, calling player.play()',
      );
      await player.play({ volume: player.volume, paused: false });
    }

    await this.queueService.savePlayerState(player);

    if (result.type === 'playlist') {
      this.logger.info(
        { guildId: interaction.guildId, count: tracks.length, playlistName: result.playlistName },
        'Playlist queued',
      );
      const playRes: PlayResult = { type: 'playlist', tracksAdded: tracks.length };
      if (result.playlistName) playRes.playlistName = result.playlistName;
      return playRes;
    }

    const track = tracks[0]!;
    this.logger.info(
      {
        guildId: interaction.guildId,
        title: track.info.title,
        uri: track.info.uri,
        source: track.info.sourceName,
        duration: track.info.duration,
        wasIdle,
        queueDepthAfter: player.queue.tracks.length,
        nodeId: player.node?.id,
      },
      wasIdle ? 'Playing track now' : 'Track queued',
    );

    return { type: wasIdle ? 'playing' : 'queued', track };
  }

  /**
   * Play a pre-resolved Track object directly — no re-search performed.
   * Use this when the track was already resolved by SearchService (e.g. select menu picks).
   */
  async playTrack(interaction: ChatInputCommandInteraction, track: Track): Promise<PlayResult> {
    if (!interaction.guildId)
      throw new AppError('This command must be used in a server.', 'GUILD_ONLY');

    const vc = this.getUserVoiceChannel(interaction);
    const player = await this.getOrCreatePlayer(interaction.guildId, vc.id, interaction.channelId);

    this.logger.info(
      {
        guildId: interaction.guildId,
        title: track.info.title,
        uri: track.info.uri,
        source: track.info.sourceName,
      },
      'Queuing pre-resolved track',
    );

    // Ensure the requester is attached (may be missing if track came from search)
    const trackWithRequester = { ...track, requester: interaction.user };

    await player.queue.add([trackWithRequester]);

    const wasIdle = !player.playing && !player.paused;

    if (wasIdle) {
      await player.play({ volume: player.volume, paused: false });
    }

    await this.queueService.savePlayerState(player);

    this.logger.info(
      { guildId: interaction.guildId, title: track.info.title, wasIdle },
      wasIdle ? 'Now playing track' : 'Track added to queue',
    );

    return { type: wasIdle ? 'playing' : 'queued', track };
  }

  /**
   * Directly enqueues pre-resolved tracks (e.g. from user playlists) and starts playback if idle.
   */
  async playTracks(interaction: ChatInputCommandInteraction, tracks: any[]): Promise<void> {
    if (!interaction.guildId)
      throw new AppError('This command must be used in a server.', 'GUILD_ONLY');

    const vc = this.getUserVoiceChannel(interaction);
    const player = await this.getOrCreatePlayer(interaction.guildId, vc.id, interaction.channelId);

    // Add to built-in Lavalink queue
    await player.queue.add(tracks);

    const wasIdle = !player.playing && !player.paused;

    if (wasIdle) {
      await player.play({ volume: player.volume, paused: false });
    }

    await this.queueService.savePlayerState(player);
  }

  // ── Playback Controls ─────────────────────────────────────────────────────

  async pause(guildId: string, skipUpdateActiveMessage = false): Promise<Track | null> {
    const player = this.getPlayer(guildId);
    if (player.paused)
      throw new StateError('Playback is already paused. Use `/resume` to continue.');
    await player.pause();
    logger.info({ guildId }, 'Paused');
    if (!skipUpdateActiveMessage) {
      await this.updateActiveMessage(guildId).catch(() => {});
    }
    return player.queue.current ?? null;
  }

  async resume(guildId: string, skipUpdateActiveMessage = false): Promise<Track | null> {
    const player = this.getPlayer(guildId);
    if (!player.paused) throw new StateError('Playback is not paused.');
    await player.resume();
    logger.info({ guildId }, 'Resumed');
    if (!skipUpdateActiveMessage) {
      await this.updateActiveMessage(guildId).catch(() => {});
    }
    return player.queue.current ?? null;
  }

  /**
   * Stop playback, clear the queue, and disconnect from voice.
   */
  async stop(guildId: string): Promise<void> {
    const player = this.getPlayer(guildId);
    await player.stopPlaying(true, true);
    await this.queueService.clearPlayerState(guildId);
    logger.info({ guildId }, 'Stopped and disconnected');
  }

  /**
   * Skip the current track (or N tracks).
   */
  async skip(guildId: string, count = 1): Promise<Track | null> {
    const player = this.getPlayer(guildId);
    const skipped = player.queue.current;

    for (let i = 0; i < count; i++) {
      const hasNext = player.queue.tracks.length > 0;
      await player.skip(0, true);
      if (!hasNext) break;
    }

    logger.info({ guildId, count }, 'Skipped track(s)');
    return skipped ?? null;
  }

  /**
   * Go back to the previously played track.
   */
  async back(guildId: string): Promise<Track | null> {
    const player = this.getPlayer(guildId);
    const previous = player.queue.previous[0];

    if (!previous) {
      throw new StateError('No previous track in history. Play some music first!');
    }

    // Re-insert current track at front of queue so it can be re-played
    if (player.queue.current) {
      await player.queue.add([player.queue.current], 0);
    }

    // Directly play the previous track via its encoded data
    await player.play({
      track: { encoded: previous.encoded ?? null },
      volume: player.volume,
      paused: false,
    });

    logger.info({ guildId, title: previous.info.title }, 'Playing previous track');
    return previous;
  }

  /**
   * Seek to a position in the current track.
   * @param positionMs - Target position in milliseconds
   */
  async seek(guildId: string, positionMs: number, skipUpdateActiveMessage = false): Promise<Track> {
    const player = this.getPlayer(guildId);
    const current = player.queue.current;

    if (!current) throw new StateError('Nothing is currently playing.');
    if (positionMs < 0 || positionMs > current.info.duration) {
      throw new AppError(
        `Seek position must be between 0 and ${Math.floor(current.info.duration / 1000)}s.`,
        'SEEK_OUT_OF_RANGE',
      );
    }

    await player.seek(positionMs);
    logger.info({ guildId, positionMs }, 'Seeked');
    if (!skipUpdateActiveMessage) {
      await this.updateActiveMessage(guildId).catch(() => {});
    }
    return current;
  }

  /**
   * Set the player volume (0–100).
   */
  async setVolume(guildId: string, volume: number, skipUpdateActiveMessage = false): Promise<void> {
    const player = this.getPlayer(guildId);
    if (volume < 0 || volume > 100) throw new AppError('Volume must be 0–100.', 'INVALID_VOLUME');

    await player.setVolume(volume, false);
    await this.queueService.saveVolume(guildId, volume);
    logger.info({ guildId, volume }, 'Volume set');
    if (!skipUpdateActiveMessage) {
      await this.updateActiveMessage(guildId).catch(() => {});
    }
  }

  // ── Premium Queue & Player Operations ────────────────────────────────────

  /**
   * Shuffle the current queue.
   */
  async shuffle(guildId: string, skipUpdateActiveMessage = false): Promise<void> {
    const player = this.getPlayer(guildId);
    if (player.queue.tracks.length < 2) {
      throw new StateError('There must be at least 2 tracks in the queue to shuffle.');
    }
    await player.queue.shuffle();
    logger.info({ guildId }, 'Queue shuffled');
    if (!skipUpdateActiveMessage) {
      await this.updateActiveMessage(guildId).catch(() => {});
    }
  }

  /**
   * Clear all tracks from the queue.
   */
  async clearQueue(guildId: string): Promise<void> {
    const player = this.getPlayer(guildId);
    await player.queue.splice(0, player.queue.tracks.length);
    logger.info({ guildId }, 'Queue cleared');
  }

  /**
   * Remove a track at a specific 1-indexed queue position.
   */
  async removeTrack(guildId: string, position: number): Promise<Track> {
    const player = this.getPlayer(guildId);
    const tracks = player.queue.tracks;

    if (position < 1 || position > tracks.length) {
      throw new ValidationError(`Position must be between 1 and ${tracks.length}.`);
    }

    const removedTrack = tracks[position - 1]!;
    await player.queue.remove(position - 1);
    logger.info({ guildId, title: removedTrack.info.title }, 'Track removed');
    return removedTrack as Track;
  }

  /**
   * Move a track from one 1-indexed position to another.
   */
  async moveTrack(guildId: string, from: number, to: number): Promise<Track> {
    const player = this.getPlayer(guildId);
    const tracks = player.queue.tracks;

    if (from < 1 || from > tracks.length) {
      throw new ValidationError(`From position must be between 1 and ${tracks.length}.`);
    }
    if (to < 1 || to > tracks.length) {
      throw new ValidationError(`To position must be between 1 and ${tracks.length}.`);
    }
    if (from === to) {
      throw new ValidationError('Source and destination positions must be different.');
    }

    const trackList = [...tracks];
    const [moved] = trackList.splice(from - 1, 1);
    if (!moved) throw new StateError('Failed to retrieve the track to move.');

    trackList.splice(to - 1, 0, moved);

    // Rebuild the queue
    await player.queue.splice(0, player.queue.tracks.length);
    await player.queue.add(trackList);

    logger.info({ guildId, from, to }, 'Track moved');
    return moved as Track;
  }

  /**
   * Skip directly to a specific 1-indexed position in the queue.
   */
  async jumpTo(guildId: string, position: number): Promise<Track> {
    const player = this.getPlayer(guildId);
    const tracks = player.queue.tracks;

    if (position < 1 || position > tracks.length) {
      throw new ValidationError(`Position must be between 1 and ${tracks.length}.`);
    }

    const targetTrack = tracks[position - 1]!;

    // Remove tracks prior to target track
    await player.queue.splice(0, position - 1);
    // Skip current track
    await player.skip(0, true);

    logger.info({ guildId, position, targetTitle: targetTrack.info.title }, 'Jumped to track');
    return targetTrack as Track;
  }

  /**
   * Toggle player repeat/loop mode.
   */
  async toggleLoop(
    guildId: string,
    mode: 'track' | 'queue' | 'off',
    skipUpdateActiveMessage = false,
  ): Promise<'track' | 'queue' | 'off'> {
    const player = this.getPlayer(guildId);
    await player.setRepeatMode(mode);
    logger.info({ guildId, mode }, 'Repeat mode updated');
    if (!skipUpdateActiveMessage) {
      await this.updateActiveMessage(guildId).catch(() => {});
    }
    return mode;
  }

  /**
   * Toggle autoplay state.
   */
  async toggleAutoplay(guildId: string, skipUpdateActiveMessage = false): Promise<boolean> {
    const player = this.getPlayer(guildId);
    const current = player.get('autoplay') === true;
    player.set('autoplay', !current);
    logger.info({ guildId, autoplay: !current }, 'Autoplay state toggled');
    if (!skipUpdateActiveMessage) {
      await this.updateActiveMessage(guildId).catch(() => {});
    }
    return !current;
  }

  /**
   * Check if autoplay is enabled.
   */
  isAutoplayEnabled(guildId: string): boolean {
    const player = this.lava.getPlayer(guildId);
    return player?.get('autoplay') === true;
  }

  /**
   * Restart the currently playing track from the beginning.
   */
  async replay(guildId: string): Promise<Track> {
    const player = this.getPlayer(guildId);
    const current = player.queue.current;
    if (!current) throw new StateError('Nothing is currently playing.');

    await player.seek(0);
    logger.info({ guildId }, 'Track replayed');
    return current;
  }

  /**
   * Stop playing and force disconnect from the voice channel.
   */
  async disconnect(guildId: string): Promise<void> {
    const player = this.getPlayer(guildId);
    await player.destroy();
    await this.queueService.clearPlayerState(guildId);
    logger.info({ guildId }, 'Disconnected and player destroyed');
  }

  // ── State queries ─────────────────────────────────────────────────────────

  getPlayerOrNull(guildId: string): Player | null {
    return this.lava.getPlayer(guildId) ?? null;
  }

  isPlaying(guildId: string): boolean {
    const player = this.lava.getPlayer(guildId);
    return player?.playing === true && !player.paused;
  }

  // ── Premium Filters & EQ Controls ─────────────────────────────────────────

  /** Set a global audio filter effect */
  async setFilter(
    guildId: string,
    filter: 'bassboost' | 'nightcore' | 'vaporwave' | 'none',
    skipUpdateActiveMessage = false,
  ): Promise<string> {
    const player = this.getPlayer(guildId);

    // Clear all filters first to prevent collision
    await player.filterManager.resetFilters();

    if (filter === 'bassboost') {
      await player.filterManager.setEQPreset('BassboostMedium');
    } else if (filter === 'nightcore') {
      await player.filterManager.toggleNightcore();
    } else if (filter === 'vaporwave') {
      await player.filterManager.toggleVaporwave();
    }

    logger.info({ guildId, filter }, 'Filter state updated');
    player.set('activeFilter', filter);
    if (!skipUpdateActiveMessage) {
      await this.updateActiveMessage(guildId).catch(() => {});
    }
    return filter;
  }

  /** Set an equalizer preset profile */
  async setEQ(
    guildId: string,
    preset: 'rock' | 'pop' | 'electronic' | 'classical' | 'gaming' | 'none',
    skipUpdateActiveMessage = false,
  ): Promise<string> {
    const player = this.getPlayer(guildId);

    if (preset === 'none') {
      await player.filterManager.clearEQ();
    } else {
      const eqMap: Record<string, string> = {
        rock: 'Rock',
        pop: 'Pop',
        electronic: 'Electronic',
        classical: 'Classic',
        gaming: 'Gaming',
      };
      const presetName = eqMap[preset];
      if (presetName) {
        await player.filterManager.setEQPreset(presetName as any);
      }
    }

    logger.info({ guildId, preset }, 'EQ preset updated');
    player.set('activeEQ', preset);
    if (!skipUpdateActiveMessage) {
      await this.updateActiveMessage(guildId).catch(() => {});
    }
    return preset;
  }

  /** Adjust playback speed (0.5x to 2.0x) */
  async setSpeed(guildId: string, speed: number, skipUpdateActiveMessage = false): Promise<number> {
    const player = this.getPlayer(guildId);
    if (speed < 0.5 || speed > 2.0) {
      throw new ValidationError('Playback speed must be between 0.5x and 2.0x.');
    }

    await player.filterManager.setSpeed(speed);
    logger.info({ guildId, speed }, 'Playback speed updated');
    player.set('activeSpeed', speed);
    if (!skipUpdateActiveMessage) {
      await this.updateActiveMessage(guildId).catch(() => {});
    }
    return speed;
  }

  // ── Premium Queue Operations ──────────────────────────────────────────────

  /** Remove duplicate tracks from the current queue */
  async removeDuplicates(guildId: string): Promise<number> {
    const player = this.getPlayer(guildId);
    const tracks = player.queue.tracks;
    const seen = new Set<string>();
    const dupes: number[] = [];

    tracks.forEach((track, index) => {
      const id = track.info.identifier;
      if (!id) return;
      if (seen.has(id)) {
        dupes.push(index);
      } else {
        seen.add(id);
      }
    });

    if (dupes.length === 0) return 0;

    for (let i = dupes.length - 1; i >= 0; i--) {
      await player.queue.remove(dupes[i]!);
    }

    logger.info({ guildId, removedCount: dupes.length }, 'Duplicates removed from queue');
    return dupes.length;
  }

  /** Swap the position of two tracks in the queue */
  async swapTracks(guildId: string, fromIndex: number, toIndex: number): Promise<void> {
    const player = this.getPlayer(guildId);
    const tracks = player.queue.tracks;

    if (fromIndex < 1 || fromIndex > tracks.length || toIndex < 1 || toIndex > tracks.length) {
      throw new ValidationError(`Positions must be between 1 and ${tracks.length}.`);
    }

    const trackList = [...tracks];
    const temp = trackList[fromIndex - 1]!;
    trackList[fromIndex - 1] = trackList[toIndex - 1]!;
    trackList[toIndex - 1] = temp;

    await player.queue.splice(0, player.queue.tracks.length);
    await player.queue.add(trackList);
    logger.info({ guildId, fromIndex, toIndex }, 'Swapped queue tracks');
  }

  /** Reverse the tracks list in the queue */
  async reverseQueue(guildId: string): Promise<void> {
    const player = this.getPlayer(guildId);
    if (player.queue.tracks.length < 2) {
      throw new StateError('Need at least 2 tracks in the queue to reverse.');
    }

    const list = [...player.queue.tracks].reverse();
    await player.queue.splice(0, player.queue.tracks.length);
    await player.queue.add(list);
    logger.info({ guildId }, 'Queue reversed');
  }

  /** Trim the queue to a set limit */
  async trimQueue(guildId: string, limit: number): Promise<number> {
    const player = this.getPlayer(guildId);
    const length = player.queue.tracks.length;

    if (limit < 1) {
      throw new ValidationError('Limit must be greater than 0.');
    }

    if (limit >= length) return 0;

    const removeCount = length - limit;
    await player.queue.splice(limit, removeCount);
    logger.info({ guildId, limit, removeCount }, 'Queue trimmed');
    return removeCount;
  }

  /** Calculate stats including estimated finish times */
  getQueueStats(guildId: string) {
    const player = this.getPlayer(guildId);
    const current = player.queue.current;

    const currentRemaining = current
      ? Math.max((current.info.duration || 0) - player.position, 0)
      : 0;
    const queueDuration = player.queue.tracks.reduce((acc, t) => acc + (t.info.duration || 0), 0);
    const totalDurationRemaining = currentRemaining + queueDuration;

    return {
      totalTracks: player.queue.tracks.length,
      currentRemaining,
      queueDuration,
      totalDurationRemaining,
    };
  }
}
