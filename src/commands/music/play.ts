import type { SlashCommand } from '@bot-types/Command.js';
import { TOKENS } from '@container/Container.js';
import { LoggerFactory } from '@infrastructure/logger/Logger.js';
import { CacheService } from '@infrastructure/cache/RedisClient.js';
import type { MusicService } from '@music/MusicService.js';
import type { SearchService, SearchSource } from '@music/SearchService.js';
import type { Track } from 'lavalink-client';
import { formatMs, truncate } from '@music/utils/TrackUtils.js';
import { type HistoryService } from '@services/HistoryService.js';
import { type PlaylistService } from '@services/PlaylistService.js';
import { createEmbed, successEmbed, errorEmbed, warnEmbed } from '@utils/embed.js';
import {
  validateAutocompleteChoices,
  buildAutocompleteChoicesFromTracks,
  buildAutocompleteChoicesFromHistory,
  AC_MAX_LENGTH,
  safeDeferReply,
  safeReplyOrEdit,
} from '@utils/DiscordValidation.js';
import {
  SlashCommandBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ComponentType,
  type GuildMember,
  PermissionsBitField,
} from 'discord.js';

// ── Autocomplete Infrastructure ───────────────────────────────────────────────

const acLogger = LoggerFactory.getLogger('Autocomplete:play');

/**
 * Per-user debounce timers.
 * Map<userId, NodeJS.Timeout>
 *
 * When a new keystroke arrives we clear the previous timer, so only the last
 * keystroke after a 300ms idle period fires the actual Lavalink search.
 */
const debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();

/**
 * Per-user AbortControllers for in-flight Lavalink searches.
 * Map<userId, AbortController>
 *
 * When a new keystroke supersedes an in-flight search we abort() the old
 * controller so SearchService can discard the stale result.
 */
const searchControllers = new Map<string, AbortController>();

/** Debounce wait in ms — keeps us well under Discord's 3s autocomplete window */
const DEBOUNCE_MS = 300;

/**
 * Hard deadline for the Lavalink search.
 * Must be well under 3000ms so we always respond before Discord expires the interaction.
 */
const SEARCH_TIMEOUT_MS = 2000;

/** Redis cache TTL for autocomplete results (seconds) */
const CACHE_TTL_SECONDS = 45;

/**
 * Returns a Promise that resolves to `null` after `ms` milliseconds.
 * Used to race against the real search so we never exceed Discord's timeout.
 */
function searchTimeout(ms: number): Promise<null> {
  return new Promise((resolve) => setTimeout(() => resolve(null), ms));
}

/**
 * Safely call interaction.respond() exactly once.
 *
 * Checks `interaction.responded` before every call, catching and logging the
 * specific Discord API error codes rather than swallowing them silently.
 * Returns true if the response was successfully sent.
 */
async function safeRespond(
  interaction: Parameters<NonNullable<SlashCommand['autocomplete']>>[0],
  choices: { name: string; value: string }[],
  meta: Record<string, unknown>,
): Promise<boolean> {
  // Guard: never call respond() twice — prevents 40060
  if (interaction.responded) {
    acLogger.warn(
      { ...meta, note: 'respond() skipped — already responded' },
      'AC double-respond prevented',
    );
    return false;
  }

  // Final pre-flight validation — enforces name/value ≤100, max 25, no dupes
  // Prevents APPLICATION_COMMAND_OPTIONS_VALUE_TOO_LARGE from reaching Discord
  const validated = validateAutocompleteChoices(choices, meta);

  try {
    await interaction.respond(validated);
    return true;
  } catch (err: any) {
    const code = err?.code ?? err?.status;
    if (code === 10062) {
      // Interaction expired — this is expected for stale autocomplete requests
      acLogger.warn({ ...meta, errCode: code }, 'AC interaction expired (10062) — ignored');
    } else if (code === 40060) {
      // Already acknowledged — race condition we're guarding against
      acLogger.warn({ ...meta, errCode: code }, 'AC already acknowledged (40060) — ignored');
    } else {
      acLogger.error({ ...meta, err }, 'AC unexpected respond() failure');
    }
    return false;
  }
}

// ── Command ───────────────────────────────────────────────────────────────────

export const command: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('play')
    .setDescription('Play a song, playlist, or search on YouTube')
    .addStringOption((opt) =>
      opt
        .setName('query')
        .setDescription('The song title, URL, playlist link, or search query')
        .setRequired(true)
        .setAutocomplete(true),
    )
    .addStringOption((opt) =>
      opt
        .setName('source')
        .setDescription('Force search on a specific source platform')
        .addChoices(
          { name: 'YouTube', value: 'youtube' },
          { name: 'YouTube Music', value: 'youtube-music' },
          { name: 'SoundCloud', value: 'soundcloud' },
        )
        .setRequired(false),
    ),

  meta: {
    category: 'music',
    guildOnly: true,
    cooldown: 3,
  },

  async execute(interaction, container) {
    const member = interaction.member as GuildMember;
    const voiceChannel = member.voice.channel;

    if (!voiceChannel) {
      await safeReplyOrEdit(interaction, {
        embeds: [
          warnEmbed('Voice Channel Required', 'You must join a voice channel to play music.'),
        ],
        ephemeral: true,
      });
      return;
    }

    // Check voice channel connect/speak permissions
    const permissions = voiceChannel.permissionsFor(interaction.client.user);
    if (
      !permissions?.has(PermissionsBitField.Flags.Connect) ||
      !permissions?.has(PermissionsBitField.Flags.Speak)
    ) {
      await safeReplyOrEdit(interaction, {
        embeds: [
          errorEmbed(
            'Missing Permissions',
            `I do not have permission to Connect or Speak in <#${voiceChannel.id}>.`,
          ),
        ],
        ephemeral: true,
      });
      return;
    }

    const musicService = container.resolve<MusicService>(TOKENS.MusicService);
    const searchService = container.resolve<SearchService>(TOKENS.SearchService);

    const existingPlayer = musicService.getPlayerOrNull(interaction.guildId!);
    if (existingPlayer && existingPlayer.voiceChannelId !== voiceChannel.id) {
      await safeReplyOrEdit(interaction, {
        embeds: [
          warnEmbed(
            'Voice Channel Mismatch',
            `I am already active in <#${existingPlayer.voiceChannelId}>. You must join that channel.`,
          ),
        ],
        ephemeral: true,
      });
      return;
    }

    const query = interaction.options.getString('query', true);
    const sourceParam = interaction.options.getString('source') as SearchSource | null;

    // CRITICAL: Defer IMMEDIATELY — Discord's 3-second window begins the moment the interaction
    // is received. Any DB call, Redis call, or network call before deferReply() risks expiry.
    await safeDeferReply(interaction);

    // Check if query is a personal playlist shortcut
    if (query.startsWith('playlist:')) {
      const playlistName = query.substring('playlist:'.length);
      const playlistService = container.resolve<PlaylistService>(TOKENS.PlaylistService);
      try {
        const playlist = await playlistService.getPlaylist(interaction.user.id, playlistName);
        const tracks = (playlist.tracks as any[]) || [];
        if (tracks.length === 0) {
          await safeReplyOrEdit(interaction, {
            embeds: [warnEmbed('Empty Playlist', `The playlist **${playlistName}** is empty.`)],
          });
          return;
        }

        const unresolvedTracks = tracks.map((t) => ({
          encoded: t.encoded,
          info: t.info,
          requester: interaction.user,
        }));

        await musicService.playTracks(interaction, unresolvedTracks);

        await safeReplyOrEdit(interaction, {
          embeds: [
            successEmbed(
              'Playlist Queued',
              `Loaded **${tracks.length}** tracks from your personal playlist **${playlistName}**.`,
            ),
          ],
        });
      } catch (err: any) {
        await safeReplyOrEdit(interaction, {
          embeds: [warnEmbed('Failed to Play Playlist', err.message || 'An error occurred.')],
        });
      }
      return;
    }

    // Check if query is a direct URL
    const isUrl = /^https?:\/\//i.test(query);

    if (isUrl) {
      try {
        const result = await musicService.play(interaction, query, sourceParam || undefined);
        const embed = createEmbed('success')
          .setTitle('✅ Added to Queue')
          .setFooter({ text: 'Phoenix Music' });

        if (result.type === 'playlist') {
          embed.setDescription(
            `Loaded playlist **[${result.playlistName}](${query})** — enqueued **${result.tracksAdded}** tracks.`,
          );
        } else if (result.track) {
          embed.setDescription(
            `Added **[${result.track.info.title}](${result.track.info.uri})** to the queue.`,
          );
        }

        await safeReplyOrEdit(interaction, { embeds: [embed] });
      } catch (err: any) {
        await safeReplyOrEdit(interaction, {
          embeds: [
            errorEmbed('Failed to Play', err.message || 'An error occurred while loading tracks.'),
          ],
        });
      }
      return;
    }

    // ── Text Search Flow (Show Select Menu) ──────────────────────────────────
    try {
      // Save search log to user history
      const historyService = container.resolve<HistoryService>(TOKENS.HistoryService);
      void historyService.addSearch(interaction.user.id, query).catch(() => {});

      const searchResult = await searchService.search(
        query,
        interaction.user,
        sourceParam || undefined,
      );

      if (searchResult.tracks.length === 0) {
        await safeReplyOrEdit(interaction, {
          embeds: [errorEmbed('No Results', `No tracks found for \`${query}\`.`)],
        });
        return;
      }

      // Display Top 10 Search Results in a Select Menu
      const tracks = searchResult.tracks.slice(0, 10);
      const listDescription = tracks
        .map(
          (t, idx) =>
            `\`${idx + 1}.\` **[${truncate(t.info.title, 55)}](${t.info.uri})** — \`${formatMs(t.info.duration)}\``,
        )
        .join('\n');

      const embed = createEmbed('music')
        .setTitle('🔍 Search Results')
        .setDescription(`Select a track from the dropdown below to play:\n\n${listDescription}`)
        .setFooter({ text: 'Selection expires in 30 seconds' });

      const selectMenu = new StringSelectMenuBuilder()
        .setCustomId('play-search-select')
        .setPlaceholder('Choose a track to play...')
        .addOptions(
          tracks.map((t, idx) => ({
            label: truncate(`${idx + 1}. ${t.info.title}`, 100),
            description: truncate(t.info.author || 'Unknown Artist', 100),
            value: idx.toString(),
          })),
        );

      const actionRow = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(selectMenu);

      await safeReplyOrEdit(interaction, {
        embeds: [embed],
        components: [actionRow],
      });

      const response = await interaction.fetchReply().catch(() => null);
      if (!response) return;

      const collector = response.createMessageComponentCollector({
        componentType: ComponentType.StringSelect,
        time: 30_000,
      });

      collector.on('collect', async (collected) => {
        if (collected.user.id !== interaction.user.id) {
          await collected.reply({
            content: '⚠️ Only the person who ran the command can choose a track.',
            ephemeral: true,
          });
          return;
        }

        await collected.deferUpdate();

        const selectedIndex = parseInt(collected.values[0]!, 10);
        const selectedTrack = tracks[selectedIndex]!;

        try {
          // Play the pre-resolved track directly — do NOT re-search the URI
          // (re-searching a YouTube URL would wrongly use 'http' platform → LOAD_FAILED)
          const playResult = await musicService.playTrack(interaction, selectedTrack);
          const success = successEmbed(
            playResult.type === 'playing' ? 'Now Playing' : 'Queued Track',
            `Loaded **[${selectedTrack.info.title}](${selectedTrack.info.uri})** — \`${formatMs(selectedTrack.info.duration)}\``,
          ).setFooter({ text: 'Phoenix Music' });

          await safeReplyOrEdit(interaction, {
            embeds: [success],
            components: [],
          });
        } catch (err: any) {
          await safeReplyOrEdit(interaction, {
            embeds: [errorEmbed('Failed to Play Selection', err.message || 'An error occurred.')],
            components: [],
          });
        }
        collector.stop('selected');
      });

      collector.on('end', async (_, reason) => {
        if (reason === 'time') {
          await safeReplyOrEdit(interaction, {
            embeds: [warnEmbed('Search Timed Out', 'You did not select a track in time.')],
            components: [],
          });
        }
      });
    } catch (err: any) {
      await safeReplyOrEdit(interaction, {
        embeds: [errorEmbed('Failed to Search', err.message || 'An error occurred during search.')],
      });
    }
  },

  /**
   * Autocomplete handler for the `query` option.
   *
   * Architecture guarantees:
   * ─────────────────────────────────────────────────────────────────────────
   * 1. respond() called AT MOST ONCE — via `safeRespond()` which checks
   *    `interaction.responded` before every call and catches 10062/40060.
   *
   * 2. Debounce (300ms) — rapid typing cancels previous timers so only
   *    the keystroke after a 300ms idle period reaches Lavalink.
   *
   * 3. AbortController cancellation — when a new keystroke arrives, the
   *    previous in-flight Lavalink search is aborted. SearchService checks
   *    the signal and returns [] for stale requests, which are discarded
   *    without calling respond().
   *
   * 4. Timeout guard (2s) — if Lavalink is slow we race against a 2s
   *    deadline. On timeout we respond([]) immediately before Discord's
   *    3s window closes.
   *
   * 5. Redis cache (45s TTL) — identical queries are served from cache
   *    without hitting Lavalink. Cache read/write errors are swallowed.
   *
   * 6. Single respond path — the catch block calls safeRespond() which
   *    itself guards with interaction.responded, preventing 40060 even
   *    when handleAutocompleteError() in interactionCreate.ts also fires.
   * ─────────────────────────────────────────────────────────────────────────
   */
  async autocomplete(interaction, container) {
    const query = interaction.options.getFocused();
    const userId = interaction.user.id;
    const guildId = interaction.guildId ?? 'DM';
    const interactionId = interaction.id;
    const t0 = Date.now();

    const logMeta = { interactionId, userId, guildId, query };

    // ── Step 1: Cancel any previous pending debounce timer for this user ──────
    const existingTimer = debounceTimers.get(userId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      debounceTimers.delete(userId);
    }

    // ── Step 2: Abort any in-flight Lavalink search for this user ────────────
    const existingController = searchControllers.get(userId);
    if (existingController) {
      existingController.abort('superseded');
      searchControllers.delete(userId);
    }

    // ── Step 3: Empty / short query → serve from history (no debounce needed) ─
    if (!query || query.trim().length < 2) {
      const historyService = container.resolve<HistoryService>(TOKENS.HistoryService);
      const playlistService = container.resolve<PlaylistService>(TOKENS.PlaylistService);

      const suggestions: { name: string; value: string }[] = [];

      try {
        // Race all three DB calls against the timeout — prevents 10062 on slow DB
        const result = await Promise.race([
          Promise.all([
            historyService.getHistory(userId, 'played'),
            playlistService.getUserPlaylists(userId),
            historyService.getHistory(userId, 'search'),
          ]),
          searchTimeout(SEARCH_TIMEOUT_MS).then(() => null),
        ]);

        if (result !== null) {
          const [played, playlists, searches] = result;

          // Add user personal playlists — value must fit in 100 chars
          playlists.forEach((p) => {
            // "playlist:" is 9 chars; reserve space for the name
            const safePlaylistValue = truncate(`playlist:${p.name}`, AC_MAX_LENGTH);
            suggestions.push({
              name: truncate(`📁 Playlist: ${p.name} (${p.tracks.length} tracks)`, AC_MAX_LENGTH),
              value: safePlaylistValue,
            });
          });

          // Add recently played — query is raw user input, may exceed 100 chars
          const playedChoices = buildAutocompleteChoicesFromHistory(
            played.slice(0, 5).map((p) => ({
              label: `▶️ Played: ${p.query}`,
              query: p.query,
            })),
            logMeta,
          );
          suggestions.push(...playedChoices);

          // Add recent searches — same, raw user input
          const searchChoices = buildAutocompleteChoicesFromHistory(
            searches.slice(0, 5).map((s) => ({
              label: `🔍 Search: ${s.query}`,
              query: s.query,
            })),
            logMeta,
          );
          suggestions.push(...searchChoices);
        }
      } catch (err) {
        acLogger.warn(
          { ...logMeta, err },
          'AC history/playlist fetch failed — returning empty suggestions',
        );
        // suggestions stays [] — safe respond below handles it
      }

      await safeRespond(interaction, suggestions, {
        ...logMeta,
        branch: 'history',
        durationMs: Date.now() - t0,
      });
      return;
    }

    // ── Step 4: Debounce — wait 300ms before firing the Lavalink search ──────
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        debounceTimers.delete(userId);
        resolve();
      }, DEBOUNCE_MS);
      debounceTimers.set(userId, timer);
    });

    // After the debounce, re-check liveness (the user may have closed the dropdown)
    if (interaction.responded) return;

    // ── Step 5: Check Redis cache ─────────────────────────────────────────────
    let cache: CacheService | null = null;
    const cacheKey = `ac:play:${query.toLowerCase().trim()}`;

    try {
      cache = new CacheService('phoenix');
      const cached = await cache.get<{ name: string; value: string }[]>(cacheKey);
      if (cached) {
        acLogger.debug({ ...logMeta, cacheHit: true, durationMs: Date.now() - t0 }, 'AC cache hit');
        await safeRespond(interaction, cached, {
          ...logMeta,
          cacheHit: true,
          durationMs: Date.now() - t0,
        });
        return;
      }
    } catch (cacheErr) {
      acLogger.warn({ ...logMeta, cacheErr }, 'AC cache read failed — continuing without cache');
    }

    // ── Step 6: AbortController for this search request ───────────────────────
    const controller = new AbortController();
    searchControllers.set(userId, controller);

    const searchService = container.resolve<SearchService>(TOKENS.SearchService);
    const searchStart = Date.now();

    try {
      // Race: Lavalink search vs hard 2-second deadline
      const tracks: Track[] | null = await Promise.race([
        searchService.autocomplete(query, interaction.user, controller.signal),
        searchTimeout(SEARCH_TIMEOUT_MS),
      ]);

      // Clean up our controller (if no newer request has replaced it)
      if (searchControllers.get(userId) === controller) {
        searchControllers.delete(userId);
      }

      const searchDurationMs = Date.now() - searchStart;
      const totalDurationMs = Date.now() - t0;

      // ── Timeout path ────────────────────────────────────────────────────────
      if (tracks === null) {
        acLogger.warn(
          { ...logMeta, searchDurationMs, totalDurationMs, timedOut: true },
          'AC Lavalink search timed out — returning empty results',
        );
        await safeRespond(interaction, [], { ...logMeta, timedOut: true, totalDurationMs });
        return;
      }

      // ── Aborted path (user kept typing — newer request took over) ───────────
      if (controller.signal.aborted) {
        acLogger.debug(
          { ...logMeta, abortReason: controller.signal.reason, totalDurationMs },
          'AC search superseded — discarding stale results without respond()',
        );
        // Do NOT respond — the newer keystroke's interaction will handle it
        return;
      }

      // ── No results path ─────────────────────────────────────────────────────
      if (tracks.length === 0) {
        acLogger.debug(
          { ...logMeta, searchDurationMs, totalDurationMs, resultCount: 0 },
          'AC no results',
        );
        await safeRespond(interaction, [], { ...logMeta, totalDurationMs });
        return;
      }

      // ── Build and cache choices ─────────────────────────────────────────────
      // buildAutocompleteChoicesFromTracks() enforces value ≤ 100:
      //   URI ≤ 100 → use URI (direct-load path in execute())
      //   URI > 100 → use "title — author" search query truncated to 100
      const choices = buildAutocompleteChoicesFromTracks(tracks, logMeta);

      // Fire-and-forget cache write — never block the Discord response on I/O
      if (cache) {
        cache.set(cacheKey, choices, CACHE_TTL_SECONDS).catch((err) => {
          acLogger.warn({ ...logMeta, err }, 'AC cache write failed');
        });
      }

      acLogger.debug(
        {
          ...logMeta,
          searchDurationMs,
          totalDurationMs,
          resultCount: choices.length,
          cacheHit: false,
          responseSent: true,
        },
        'AC search complete',
      );

      await safeRespond(interaction, choices, {
        ...logMeta,
        searchDurationMs,
        totalDurationMs,
        cacheHit: false,
      });
    } catch (err) {
      // Clean up our controller
      if (searchControllers.get(userId) === controller) {
        searchControllers.delete(userId);
      }

      acLogger.warn(
        { ...logMeta, err, totalDurationMs: Date.now() - t0 },
        'AC search threw — returning empty results',
      );

      // Single respond path — safeRespond guards against double-respond internally
      await safeRespond(interaction, [], { ...logMeta, totalDurationMs: Date.now() - t0 });
    }
  },
};
