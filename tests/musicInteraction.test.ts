import { jest } from '@jest/globals';
import {
  event as interactionCreateEvent,
  setContainer as setInteractionContainer,
} from '../src/events/interaction/interactionCreate';
import {
  event as voiceStateUpdateEvent,
  setContainer as setVoiceContainer,
} from '../src/events/guild/voiceStateUpdate';
import { PlayerEventHandler } from '../src/music/PlayerEventHandler';
import { TOKENS } from '../src/container/Container';
import { ActionRowBuilder } from 'discord.js';

describe('Phoenix Music Bot Control System Refactor', () => {
  let mockPrisma: any;
  let mockMusicService: any;
  let mockLyricsService: any;
  let mockContainer: any;
  let mockInteraction: any;
  let mockPlayer: any;
  let mockClient: any;

  beforeEach(() => {
    // Spy on ActionRowBuilder.from
    jest.spyOn(ActionRowBuilder, 'from').mockImplementation((row: any) => {
      return {
        components: row.components.map((comp: any) => {
          return {
            setDisabled: jest.fn().mockReturnThis(),
            ...comp,
          };
        }),
      } as any;
    });

    // Setup Mock Prisma
    mockPrisma = {
      user: {
        upsert: jest.fn().mockResolvedValue({}),
      },
      guild: {
        upsert: jest.fn().mockResolvedValue({}),
      },
      userFavorite: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({}),
      },
    };

    // Setup Mock Player
    mockPlayer = {
      guildId: 'guild123',
      volume: 80,
      paused: false,
      repeatMode: 'off',
      voiceChannelId: 'vc123',
      get: jest.fn().mockReturnValue(false),
      set: jest.fn(),
      pause: jest.fn().mockResolvedValue(undefined),
      resume: jest.fn().mockResolvedValue(undefined),
      skip: jest.fn().mockResolvedValue(undefined),
      destroy: jest.fn().mockResolvedValue(undefined),
      queue: {
        current: {
          info: {
            title: 'Test Song',
            author: 'Test Artist',
            uri: 'https://youtube.com/watch?v=123',
            duration: 180000,
          },
          requester: { id: 'user123', username: 'tester' },
        },
        tracks: [],
        previous: [],
      },
      node: {
        id: 'node1',
        connected: true,
        ping: 15,
      },
      filterManager: {
        resetFilters: jest.fn().mockResolvedValue(undefined),
        setEQPreset: jest.fn().mockResolvedValue(undefined),
        setSpeed: jest.fn().mockResolvedValue(undefined),
      },
    };

    // Setup Mock MusicService
    mockMusicService = {
      getPlayerOrNull: jest.fn().mockReturnValue(mockPlayer),
      getActiveMessage: jest.fn().mockReturnValue({ channelId: 'txt123', messageId: 'msg123' }),
      deleteActiveMessage: jest.fn(),
      resume: jest.fn().mockImplementation(async () => {
        mockPlayer.paused = false;
      }),
      pause: jest.fn().mockImplementation(async () => {
        mockPlayer.paused = true;
      }),
      skip: jest.fn(),
      stop: jest.fn(),
      disconnect: jest.fn(),
      setVolume: jest.fn().mockImplementation(async (g, vol) => {
        mockPlayer.volume = vol;
      }),
      toggleLoop: jest.fn().mockImplementation(async (g, mode) => {
        mockPlayer.repeatMode = mode;
      }),
      setFilter: jest.fn(),
      setEQ: jest.fn(),
      setSpeed: jest.fn(),
    };

    // Setup Mock LyricsService
    mockLyricsService = {
      getLyricsForTrack: jest.fn().mockResolvedValue({
        title: 'Test Song',
        artist: 'Test Artist',
        lyrics: 'Line 1 of test lyrics\nLine 2 of test lyrics',
      }),
    };

    // Setup DI Container Mock
    mockContainer = {
      resolve: jest.fn((token) => {
        if (token === TOKENS.PrismaClient) return mockPrisma;
        if (token === TOKENS.MusicService) return mockMusicService;
        if (token === TOKENS.LyricsService) return mockLyricsService;
        return null;
      }),
    };

    // Initialize module-level container variables
    setInteractionContainer(mockContainer);
    setVoiceContainer(mockContainer);

    // Setup Mock Client & Channels Cache
    mockClient = {
      user: { id: 'bot123', username: 'Phoenix' },
      channels: {
        cache: {
          get: jest.fn().mockReturnValue({
            name: 'Music Channel',
            bitrate: 64000,
            isTextBased: () => true,
            messages: {
              fetch: jest.fn().mockResolvedValue({
                components: [],
                edit: jest.fn().mockResolvedValue({}),
              }),
            },
          }),
        },
      },
    };

    // Setup Mock Interaction
    mockInteraction = {
      guildId: 'guild123',
      user: { id: 'user123', username: 'tester' },
      message: {
        id: 'msg123',
        components: [
          {
            components: [{ customId: 'music:pause', setDisabled: jest.fn() }],
          },
        ],
      },
      customId: 'music:pause',
      isChatInputCommand: () => false,
      isButton: () => true,
      isStringSelectMenu: () => false,
      deferUpdate: jest.fn().mockResolvedValue(undefined),
      deferReply: jest.fn().mockResolvedValue(undefined),
      editReply: jest.fn().mockResolvedValue(undefined),
      reply: jest.fn().mockResolvedValue(undefined),
      update: jest.fn().mockResolvedValue(undefined),
      followUp: jest.fn().mockResolvedValue(undefined),
      member: {
        voice: {
          channelId: 'vc123',
        },
      },
      client: mockClient,
    };
  });

  it('should process button clicks and trigger corresponding music actions successfully', async () => {
    mockInteraction.customId = 'music:pause';

    await interactionCreateEvent.execute(mockInteraction);

    expect(mockInteraction.deferUpdate).toHaveBeenCalled();
    expect(mockMusicService.pause).toHaveBeenCalledWith('guild123', true);
  });

  it('should reject button click with wrong channel alert if user is in a different channel', async () => {
    mockInteraction.customId = 'music:pause';
    mockInteraction.member.voice.channelId = 'vc_other';

    await interactionCreateEvent.execute(mockInteraction);

    expect(mockInteraction.deferUpdate).toHaveBeenCalled();
    expect(mockInteraction.reply).toHaveBeenCalledWith(
      expect.objectContaining({
        embeds: expect.any(Array),
        ephemeral: true,
      }),
    );
  });

  it('should silently ignore interactions on stale now playing messages', async () => {
    mockInteraction.customId = 'music:pause';
    mockInteraction.message.id = 'stale_msg';

    await interactionCreateEvent.execute(mockInteraction);

    expect(mockInteraction.deferUpdate).toHaveBeenCalled();
    // For stale message, it should return early without executing any actions
    expect(mockMusicService.pause).not.toHaveBeenCalled();
  });

  it('should destroy player on unexpected voice disconnect', async () => {
    const oldState: any = { channelId: 'vc123' };
    const newState: any = {
      channelId: null,
      client: mockClient,
      guild: { id: 'guild123' },
      id: 'bot123',
    };

    await voiceStateUpdateEvent.execute(oldState, newState);

    expect(mockPlayer.destroy).toHaveBeenCalled();
  });
});
