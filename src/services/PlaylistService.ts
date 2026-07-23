import { NotFoundError, PermissionError, ValidationError } from '@domain/errors/AppError.js';
import type { IService } from '@domain/interfaces/IService.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import type { SearchService } from '@music/SearchService.js';
import type { PrismaClient } from '@prisma/client';
import type { Track } from 'lavalink-client';

/**
 * PlaylistService — manages custom user playlists, visibility states,
 * metadata updates, and external platform (Spotify, YT, SoundCloud) imports.
 */
export class PlaylistService implements IService {
  private readonly logger = LoggerFactory.getLogger('PlaylistService');

  constructor(
    private readonly prisma: PrismaClient,
    private readonly searchService: SearchService,
  ) {}

  async initialize(): Promise<void> {
    this.logger.info('PlaylistService initialized');
  }

  /** Create a new personal playlist */
  async createPlaylist(userId: string, name: string, isPublic = false): Promise<any> {
    const existing = await this.prisma.playlist.findFirst({
      where: { userId, name },
    });
    if (existing) {
      throw new ValidationError(`You already have a playlist named "${name}".`);
    }

    return this.prisma.playlist.create({
      data: {
        name,
        userId,
        isPublic,
        tracks: [],
      },
    });
  }

  /** Delete a playlist by name */
  async deletePlaylist(userId: string, name: string): Promise<void> {
    const playlist = await this.prisma.playlist.findFirst({
      where: { userId, name },
    });
    if (!playlist) {
      throw new NotFoundError('Playlist', name);
    }

    await this.prisma.playlist.delete({
      where: { id: playlist.id },
    });
  }

  /** Rename a playlist */
  async renamePlaylist(userId: string, oldName: string, newName: string): Promise<any> {
    const playlist = await this.prisma.playlist.findFirst({
      where: { userId, name: oldName },
    });
    if (!playlist) {
      throw new NotFoundError('Playlist', oldName);
    }

    const existingNew = await this.prisma.playlist.findFirst({
      where: { userId, name: newName },
    });
    if (existingNew) {
      throw new ValidationError(`You already have a playlist named "${newName}".`);
    }

    return this.prisma.playlist.update({
      where: { id: playlist.id },
      data: { name: newName },
    });
  }

  /** Duplicate a playlist */
  async duplicatePlaylist(userId: string, name: string, duplicateName: string): Promise<any> {
    const playlist = await this.prisma.playlist.findFirst({
      where: { userId, name },
    });
    if (!playlist) {
      throw new NotFoundError('Playlist', name);
    }

    const existingNew = await this.prisma.playlist.findFirst({
      where: { userId, name: duplicateName },
    });
    if (existingNew) {
      throw new ValidationError(`You already have a playlist named "${duplicateName}".`);
    }

    return this.prisma.playlist.create({
      data: {
        name: duplicateName,
        userId,
        tracks: playlist.tracks || [],
        isPublic: playlist.isPublic,
        artworkUrl: playlist.artworkUrl,
      },
    });
  }

  /** Toggle whether a playlist is favorited */
  async toggleFavorite(userId: string, name: string): Promise<any> {
    const playlist = await this.prisma.playlist.findFirst({
      where: { userId, name },
    });
    if (!playlist) {
      throw new NotFoundError('Playlist', name);
    }

    return this.prisma.playlist.update({
      where: { id: playlist.id },
      data: { isFavorite: !playlist.isFavorite },
    });
  }

  /** Update playlist visibility */
  async setVisibility(userId: string, name: string, isPublic: boolean): Promise<any> {
    const playlist = await this.prisma.playlist.findFirst({
      where: { userId, name },
    });
    if (!playlist) {
      throw new NotFoundError('Playlist', name);
    }

    return this.prisma.playlist.update({
      where: { id: playlist.id },
      data: { isPublic },
    });
  }

  /** Clone another user's public playlist */
  async clonePublicPlaylist(
    userId: string,
    targetPlaylistId: string,
    cloneName: string,
  ): Promise<any> {
    const target = await this.prisma.playlist.findUnique({
      where: { id: targetPlaylistId },
    });

    if (!target) {
      throw new NotFoundError('Playlist ID', targetPlaylistId);
    }

    if (!target.isPublic && target.userId !== userId) {
      throw new PermissionError('This playlist is private and cannot be cloned.');
    }

    const existing = await this.prisma.playlist.findFirst({
      where: { userId, name: cloneName },
    });
    if (existing) {
      throw new ValidationError(`You already have a playlist named "${cloneName}".`);
    }

    return this.prisma.playlist.create({
      data: {
        name: cloneName,
        userId,
        tracks: target.tracks || [],
        isPublic: false,
        artworkUrl: target.artworkUrl,
      },
    });
  }

  /** Get all playlists for a user */
  async getUserPlaylists(userId: string): Promise<any[]> {
    return this.prisma.playlist.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
    });
  }

  /** Get all public playlists */
  async getPublicPlaylists(): Promise<any[]> {
    return this.prisma.playlist.findMany({
      where: { isPublic: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  /** Retrieve a playlist by name */
  async getPlaylist(userId: string, name: string): Promise<any> {
    const playlist = await this.prisma.playlist.findFirst({
      where: { userId, name },
    });
    if (!playlist) {
      throw new NotFoundError('Playlist', name);
    }
    return playlist;
  }

  /** Retrieve a playlist by ID */
  async getPlaylistById(id: string): Promise<any> {
    const playlist = await this.prisma.playlist.findUnique({
      where: { id },
    });
    if (!playlist) {
      throw new NotFoundError('Playlist ID', id);
    }
    return playlist;
  }

  /** Import songs from external platform URL (Spotify, YT, SoundCloud) */
  async importExternalPlaylist(
    userId: string,
    playlistName: string,
    urlOrQuery: string,
    requester: unknown,
  ): Promise<any> {
    const searchResult = await this.searchService.search(urlOrQuery, requester);
    if (!searchResult.tracks || searchResult.tracks.length === 0) {
      throw new ValidationError('Could not resolve any tracks from the provided source.');
    }

    let playlist = await this.prisma.playlist.findFirst({
      where: { userId, name: playlistName },
    });

    if (!playlist) {
      playlist = await this.createPlaylist(userId, playlistName, false);
    }

    const serializedTracks = searchResult.tracks.map((track) => ({
      encoded: track.encoded,
      info: {
        title: track.info.title,
        author: track.info.author,
        uri: track.info.uri,
        duration: track.info.duration,
        identifier: track.info.identifier,
        sourceName: track.info.sourceName,
        artworkUrl: track.info.artworkUrl || null,
      },
    }));

    const currentTracks = (playlist!.tracks as any[]) || [];
    const updatedTracks = [...currentTracks, ...serializedTracks];
    const artworkUrl = playlist!.artworkUrl || searchResult.tracks[0]?.info.artworkUrl || null;

    return this.prisma.playlist.update({
      where: { id: playlist!.id },
      data: {
        tracks: updatedTracks,
        artworkUrl,
      },
    });
  }

  /** Append a single track */
  async addTrack(userId: string, name: string, track: Track): Promise<any> {
    const playlist = await this.getPlaylist(userId, name);
    const serialized = {
      encoded: track.encoded,
      info: {
        title: track.info.title,
        author: track.info.author,
        uri: track.info.uri,
        duration: track.info.duration,
        identifier: track.info.identifier,
        sourceName: track.info.sourceName,
        artworkUrl: track.info.artworkUrl || null,
      },
    };

    const tracks = [...((playlist.tracks as any[]) || []), serialized];
    const artworkUrl = playlist.artworkUrl || track.info.artworkUrl || null;

    return this.prisma.playlist.update({
      where: { id: playlist.id },
      data: { tracks, artworkUrl },
    });
  }

  /** Remove a track by index */
  async removeTrack(userId: string, name: string, position: number): Promise<any> {
    const playlist = await this.getPlaylist(userId, name);
    const tracks = (playlist.tracks as any[]) || [];

    if (position < 1 || position > tracks.length) {
      throw new ValidationError(`Position must be between 1 and ${tracks.length}.`);
    }

    tracks.splice(position - 1, 1);

    return this.prisma.playlist.update({
      where: { id: playlist.id },
      data: { tracks },
    });
  }

  /** Export playlist as stringified JSON */
  async exportPlaylist(userId: string, name: string): Promise<string> {
    const playlist = await this.getPlaylist(userId, name);
    return JSON.stringify({
      name: playlist.name,
      tracks: playlist.tracks,
      artworkUrl: playlist.artworkUrl,
    });
  }

  /** Import playlist from stringified JSON */
  async importPlaylist(userId: string, name: string, jsonPayload: string): Promise<any> {
    try {
      const data = JSON.parse(jsonPayload);
      if (!data.name || !Array.isArray(data.tracks)) {
        throw new ValidationError('Invalid playlist JSON. Must contain name and tracks.');
      }

      const existing = await this.prisma.playlist.findFirst({
        where: { userId, name },
      });
      if (existing) {
        throw new ValidationError(`You already have a playlist named "${name}".`);
      }

      return this.prisma.playlist.create({
        data: {
          name,
          userId,
          tracks: data.tracks,
          artworkUrl: data.artworkUrl || null,
        },
      });
    } catch (err: any) {
      if (err instanceof ValidationError) throw err;
      throw new ValidationError(`Failed to parse playlist JSON: ${err.message}`);
    }
  }
}
