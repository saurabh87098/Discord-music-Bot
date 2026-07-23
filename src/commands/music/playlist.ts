import type { SlashCommand } from '@bot-types/Command.js';
import { TOKENS } from '@container/Container.js';
import { type MusicService } from '@music/MusicService.js';
import { type PlaylistService } from '@services/PlaylistService.js';
import { warnEmbed, successEmbed, infoEmbed, createEmbed } from '@utils/embed.js';
import {
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type AutocompleteInteraction,
} from 'discord.js';
import type { UnresolvedTrack } from 'lavalink-client';

export const command: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('playlist')
    .setDescription('Manage your personal music playlists')
    // Create subcommand
    .addSubcommand((sub) =>
      sub
        .setName('create')
        .setDescription('Create a new playlist')
        .addStringOption((opt) =>
          opt.setName('name').setDescription('Name of the playlist').setRequired(true),
        )
        .addBooleanOption((opt) =>
          opt
            .setName('public')
            .setDescription('Make the playlist visible to other users')
            .setRequired(false),
        ),
    )
    // Delete subcommand
    .addSubcommand((sub) =>
      sub
        .setName('delete')
        .setDescription('Delete an existing playlist')
        .addStringOption((opt) =>
          opt
            .setName('name')
            .setDescription('Name of the playlist')
            .setRequired(true)
            .setAutocomplete(true),
        ),
    )
    // List subcommand
    .addSubcommand((sub) =>
      sub
        .setName('list')
        .setDescription('List all your playlists')
        .addBooleanOption((opt) =>
          opt
            .setName('public')
            .setDescription('Show public playlists from other users instead')
            .setRequired(false),
        ),
    )
    // Add track subcommand
    .addSubcommand((sub) =>
      sub
        .setName('add')
        .setDescription('Add a song to a playlist')
        .addStringOption((opt) =>
          opt
            .setName('name')
            .setDescription('Name of the playlist')
            .setRequired(true)
            .setAutocomplete(true),
        )
        .addStringOption((opt) =>
          opt
            .setName('song')
            .setDescription('Search query or URL (YouTube, Spotify, etc.) to add')
            .setRequired(true),
        ),
    )
    // Remove track subcommand
    .addSubcommand((sub) =>
      sub
        .setName('remove')
        .setDescription('Remove a song from a playlist')
        .addStringOption((opt) =>
          opt
            .setName('name')
            .setDescription('Name of the playlist')
            .setRequired(true)
            .setAutocomplete(true),
        )
        .addIntegerOption((opt) =>
          opt
            .setName('position')
            .setDescription('The 1-indexed track position in the playlist to remove')
            .setRequired(true),
        ),
    )
    // Play subcommand
    .addSubcommand((sub) =>
      sub
        .setName('play')
        .setDescription('Load and play one of your playlists')
        .addStringOption((opt) =>
          opt
            .setName('name')
            .setDescription('Name of the playlist')
            .setRequired(true)
            .setAutocomplete(true),
        ),
    )
    // Export subcommand
    .addSubcommand((sub) =>
      sub
        .setName('export')
        .setDescription('Export a playlist as JSON')
        .addStringOption((opt) =>
          opt
            .setName('name')
            .setDescription('Name of the playlist')
            .setRequired(true)
            .setAutocomplete(true),
        ),
    )
    // Import subcommand
    .addSubcommand((sub) =>
      sub
        .setName('import')
        .setDescription('Import a playlist from exported JSON')
        .addStringOption((opt) =>
          opt.setName('name').setDescription('Name for the new playlist').setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName('json')
            .setDescription('Paste the JSON export payload here')
            .setRequired(true),
        ),
    )
    // Clone subcommand
    .addSubcommand((sub) =>
      sub
        .setName('clone')
        .setDescription("Clone another user's public playlist")
        .addStringOption((opt) =>
          opt.setName('id').setDescription('The target playlist unique ID').setRequired(true),
        )
        .addStringOption((opt) =>
          opt.setName('name').setDescription('Name for your cloned playlist').setRequired(true),
        ),
    )
    // Favorite subcommand
    .addSubcommand((sub) =>
      sub
        .setName('favorite')
        .setDescription('Toggle favorite tag for a playlist')
        .addStringOption((opt) =>
          opt
            .setName('name')
            .setDescription('Name of the playlist')
            .setRequired(true)
            .setAutocomplete(true),
        ),
    ),

  meta: {
    category: 'music',
    cooldown: 5,
  },

  async execute(interaction: ChatInputCommandInteraction, container): Promise<void> {
    await interaction.deferReply({ ephemeral: true });

    const playlistService = container.resolve<PlaylistService>(TOKENS.PlaylistService);
    const musicService = container.resolve<MusicService>(TOKENS.MusicService);
    const sub = interaction.options.getSubcommand();

    const userId = interaction.user.id;

    if (sub === 'create') {
      const name = interaction.options.getString('name', true).trim();
      const isPublic = interaction.options.getBoolean('public') ?? false;

      const playlist = await playlistService.createPlaylist(userId, name, isPublic);
      await interaction.editReply({
        embeds: [
          successEmbed(
            'Playlist Created',
            `Successfully created playlist **${playlist.name}** (${playlist.isPublic ? 'Public' : 'Private'}).`,
          ),
        ],
      });
      return;
    }

    if (sub === 'delete') {
      const name = interaction.options.getString('name', true);
      await playlistService.deletePlaylist(userId, name);
      await interaction.editReply({
        embeds: [successEmbed('Playlist Deleted', `Successfully deleted playlist **${name}**.`)],
      });
      return;
    }

    if (sub === 'list') {
      const showPublic = interaction.options.getBoolean('public') ?? false;
      const list = showPublic
        ? await playlistService.getPublicPlaylists()
        : await playlistService.getUserPlaylists(userId);

      if (list.length === 0) {
        await interaction.editReply({
          embeds: [
            infoEmbed(
              'No Playlists Found',
              showPublic
                ? 'There are no public playlists shared on this bot yet.'
                : 'You do not have any saved playlists. Create one with `/playlist create`.',
            ),
          ],
        });
        return;
      }

      const desc = list
        .map((p, idx) => {
          const trackCount = Array.isArray(p.tracks) ? p.tracks.length : 0;
          const visibility = p.isPublic ? '🔓 Public' : '🔒 Private';
          const fav = p.isFavorite ? '⭐ ' : '';
          return `\`${idx + 1}.\` **${fav}${p.name}** (${trackCount} tracks) • ${visibility} • ID: \`${p.id}\``;
        })
        .join('\n');

      const embed = createEmbed('music')
        .setTitle(showPublic ? '🔓 Public Shared Playlists' : '🎵 Your Music Playlists')
        .setDescription(desc);

      await interaction.editReply({ embeds: [embed] });
      return;
    }

    if (sub === 'add') {
      const name = interaction.options.getString('name', true);
      const song = interaction.options.getString('song', true);

      // Search & import tracks
      await playlistService.importExternalPlaylist(userId, name, song, interaction.user);
      const updated = await playlistService.getPlaylist(userId, name);
      const addedCount = updated.tracks.length;

      await interaction.editReply({
        embeds: [
          successEmbed(
            'Tracks Added',
            `Successfully processed query. Playlist **${name}** now contains **${addedCount}** tracks.`,
          ),
        ],
      });
      return;
    }

    if (sub === 'remove') {
      const name = interaction.options.getString('name', true);
      const position = interaction.options.getInteger('position', true);

      await playlistService.removeTrack(userId, name, position);
      await interaction.editReply({
        embeds: [
          successEmbed(
            'Track Removed',
            `Successfully removed track at position **#${position}** from playlist **${name}**.`,
          ),
        ],
      });
      return;
    }

    if (sub === 'favorite') {
      const name = interaction.options.getString('name', true);
      const isFav = await playlistService.toggleFavorite(userId, name);

      await interaction.editReply({
        embeds: [
          successEmbed(
            isFav ? '⭐ Playlist Favorited' : '⭐ Playlist Unfavorited',
            `Successfully favorited playlist **${name}**.`,
          ),
        ],
      });
      return;
    }

    if (sub === 'clone') {
      const id = interaction.options.getString('id', true).trim();
      const name = interaction.options.getString('name', true).trim();

      const clone = await playlistService.clonePublicPlaylist(userId, id, name);
      await interaction.editReply({
        embeds: [
          successEmbed(
            'Playlist Cloned',
            `Successfully cloned playlist to your personal list as **${clone.name}**.`,
          ),
        ],
      });
      return;
    }

    if (sub === 'export') {
      const name = interaction.options.getString('name', true);
      const payload = await playlistService.exportPlaylist(userId, name);

      await interaction.editReply({
        content: `Here is your JSON export payload for **${name}**. Save it somewhere safe!`,
        embeds: [
          createEmbed('music')
            .setTitle(`📤 Export Data: ${name}`)
            .setDescription(`\`\`\`json\n${payload.substring(0, 3900)}\n\`\`\``),
        ],
      });
      return;
    }

    if (sub === 'import') {
      const name = interaction.options.getString('name', true).trim();
      const json = interaction.options.getString('json', true);

      await playlistService.importPlaylist(userId, name, json);
      await interaction.editReply({
        embeds: [
          successEmbed('Playlist Imported', `Successfully imported playlist as **${name}**.`),
        ],
      });
      return;
    }

    if (sub === 'play') {
      const name = interaction.options.getString('name', true);
      const playlist = await playlistService.getPlaylist(userId, name);
      const tracks = (playlist.tracks as any[]) || [];

      if (tracks.length === 0) {
        await interaction.editReply({
          embeds: [
            warnEmbed('Empty Playlist', `The playlist **${name}** does not have any tracks in it.`),
          ],
        });
        return;
      }

      // Check member voice state
      const member = interaction.member as any;
      const voiceChannel = member?.voice?.channel;
      if (!voiceChannel) {
        await interaction.editReply({
          embeds: [
            warnEmbed('Voice Channel Required', 'You must be in a voice channel to play music.'),
          ],
        });
        return;
      }

      // Convert stored tracks back into unresolved tracks for Lavalink player ingestion
      const unresolvedTracks: UnresolvedTrack[] = tracks.map((t) => ({
        encoded: t.encoded,
        info: t.info,
        requester: interaction.user,
      })) as any[];

      // Play tracks
      await musicService.playTracks(interaction, unresolvedTracks);

      await interaction.editReply({
        embeds: [
          successEmbed(
            'Playlist Queued',
            `Loaded **${tracks.length}** tracks from playlist **${name}** into the player queue.`,
          ),
        ],
      });
      return;
    }
  },

  async autocomplete(interaction: AutocompleteInteraction, container): Promise<void> {
    const playlistService = container.resolve<PlaylistService>(TOKENS.PlaylistService);
    const focused = interaction.options.getFocused();

    try {
      const playlists = await playlistService.getUserPlaylists(interaction.user.id);
      const filtered = playlists
        .map((p) => p.name)
        .filter((name) => name.toLowerCase().includes(focused.toLowerCase()))
        .slice(0, 25);

      await interaction.respond(filtered.map((name) => ({ name, value: name })));
    } catch {
      await interaction.respond([]);
    }
  },
};
