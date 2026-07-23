import React, { useEffect, useState } from 'react';
import { io, Socket } from 'socket.io-client';

interface Track {
  info: {
    title: string;
    author: string;
    uri: string;
    duration: number;
  };
}

export default function Dashboard() {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [guildId, setGuildId] = useState<string>('');
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [volume, setVolume] = useState<number>(80);
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [leaderboard, setLeaderboard] = useState<any>(null);

  // Initialize socket connection
  useEffect(() => {
    const socketClient = io('http://localhost:3000');
    setSocket(socketClient);

    socketClient.on('connect', () => {
      console.log('Connected to Phoenix WebSockets Gateway');
    });

    socketClient.on('track_start', (data: any) => {
      if (data.guildId === guildId) {
        setCurrentTrack(data.track);
        setIsPlaying(true);
      }
    });

    socketClient.on('track_end', (data: any) => {
      if (data.guildId === guildId) {
        setCurrentTrack(null);
        setIsPlaying(false);
      }
    });

    socketClient.on('player_destroyed', (data: any) => {
      if (data.guildId === guildId) {
        setCurrentTrack(null);
        setIsPlaying(false);
      }
    });

    // Fetch leaderboard stats
    fetch('http://localhost:3000/api/v1/leaderboard')
      .then((res) => res.json())
      .then((data) => setLeaderboard(data))
      .catch((err) => console.error('Failed to load stats', err));

    return () => {
      socketClient.disconnect();
    };
  }, [guildId]);

  // Join server room
  const handleJoinServer = (id: string) => {
    if (socket && id) {
      if (guildId) socket.emit('leave_guild', guildId);
      setGuildId(id);
      socket.emit('join_guild', id);

      // Fetch active player details
      fetch(`http://localhost:3000/api/v1/guilds/${id}/player`)
        .then((res) => res.json())
        .then((data) => {
          if (data.current) {
            setCurrentTrack({ info: data.current });
            setIsPlaying(data.playing);
            setVolume(data.volume);
          } else {
            setCurrentTrack(null);
            setIsPlaying(false);
          }
        })
        .catch(() => {
          setCurrentTrack(null);
          setIsPlaying(false);
        });
    }
  };

  const applyEQPreset = (preset: string) => {
    if (!guildId) return;
    fetch(`http://localhost:3000/api/v1/guilds/${guildId}/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preferredEQ: preset }),
    }).catch((err) => console.error(err));
  };

  const handleVolumeChange = (vol: number) => {
    setVolume(vol);
    if (!guildId) return;
    fetch(`http://localhost:3000/api/v1/guilds/${guildId}/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ defaultVolume: vol }),
    }).catch((err) => console.error(err));
  };

  return (
    <div
      style={{
        backgroundColor: '#0f172a',
        color: '#f8fafc',
        minHeight: '100vh',
        fontFamily: 'system-ui',
        padding: '2rem',
      }}
    >
      <header
        style={{ marginBottom: '2rem', borderBottom: '1px solid #334155', paddingBottom: '1rem' }}
      >
        <h1 style={{ fontSize: '2rem', margin: 0, color: '#38bdf8' }}>
          🔥 Phoenix Music Dashboard
        </h1>
        <p style={{ margin: '0.5rem 0 0', color: '#94a3b8' }}>
          Real-time playback control and server diagnostics panel
        </p>
      </header>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '2rem' }}>
        {/* Left Side: Server Selector & Quick Stats */}
        <div>
          <div
            style={{
              background: '#1e293b',
              padding: '1.5rem',
              borderRadius: '8px',
              marginBottom: '1.5rem',
            }}
          >
            <h3 style={{ margin: '0 0 1rem', color: '#38bdf8' }}>🔌 Select Guild</h3>
            <input
              type="text"
              placeholder="Enter Discord Guild ID"
              style={{
                width: '100%',
                padding: '0.75rem',
                borderRadius: '4px',
                border: '1px solid #475569',
                background: '#0f172a',
                color: '#fff',
                boxSizing: 'border-box',
              }}
              onBlur={(e) => handleJoinServer(e.target.value)}
            />
            {guildId && (
              <p style={{ marginTop: '0.75rem', color: '#4ade80' }}>
                ✓ Connected to room: <strong>{guildId}</strong>
              </p>
            )}
          </div>

          {leaderboard && (
            <div style={{ background: '#1e293b', padding: '1.5rem', borderRadius: '8px' }}>
              <h3 style={{ margin: '0 0 1rem', color: '#f43f5e' }}>📊 Top Listeners</h3>
              {leaderboard.listeners?.slice(0, 5).map((l: any, idx: number) => (
                <div
                  key={l.userId}
                  style={{ padding: '0.5rem 0', borderBottom: '1px solid #334155' }}
                >
                  <span>
                    #{idx + 1} User: <strong>{l.userId}</strong>
                  </span>
                  <span style={{ float: 'right', color: '#fb7185' }}>{l._count.id} plays</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right Side: Player Panel */}
        <div
          style={{
            background: '#1e293b',
            padding: '2rem',
            borderRadius: '8px',
            border: '1px solid #334155',
          }}
        >
          <h2
            style={{
              margin: '0 0 1.5rem',
              borderBottom: '1px solid #334155',
              paddingBottom: '0.5rem',
            }}
          >
            📻 Stream Control
          </h2>

          {currentTrack ? (
            <div style={{ marginBottom: '2rem' }}>
              <div
                style={{
                  background: '#0f172a',
                  padding: '1.5rem',
                  borderRadius: '6px',
                  borderLeft: '4px solid #38bdf8',
                }}
              >
                <h4 style={{ margin: 0, color: '#38bdf8' }}>NOW PLAYING</h4>
                <p style={{ fontSize: '1.25rem', fontWeight: 'bold', margin: '0.5rem 0 0' }}>
                  {currentTrack.info.title}
                </p>
                <p style={{ margin: '0.25rem 0 0', color: '#94a3b8' }}>
                  by {currentTrack.info.author}
                </p>
              </div>

              {/* Volume Slider */}
              <div style={{ marginTop: '1.5rem' }}>
                <label style={{ display: 'block', marginBottom: '0.5rem', color: '#94a3b8' }}>
                  Volume: {volume}%
                </label>
                <input
                  type="range"
                  min="0"
                  max="150"
                  value={volume}
                  onChange={(e) => handleVolumeChange(parseInt(e.target.value))}
                  style={{ width: '100%' }}
                />
              </div>

              {/* EQ presets bar */}
              <div style={{ marginTop: '1.5rem' }}>
                <label style={{ display: 'block', marginBottom: '0.5rem', color: '#94a3b8' }}>
                  Equalizer Preset
                </label>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  {['flat', 'bassboost', 'vocalboost', 'rock', 'pop', 'edm'].map((preset) => (
                    <button
                      key={preset}
                      onClick={() => applyEQPreset(preset)}
                      style={{
                        padding: '0.5rem 1rem',
                        background: '#334155',
                        border: 'none',
                        borderRadius: '4px',
                        color: '#fff',
                        cursor: 'pointer',
                      }}
                    >
                      {preset.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div
              style={{
                padding: '3rem',
                textAlign: 'center',
                background: '#0f172a',
                borderRadius: '6px',
                color: '#64748b',
              }}
            >
              Select an active Discord Server ID to view streaming controls.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
