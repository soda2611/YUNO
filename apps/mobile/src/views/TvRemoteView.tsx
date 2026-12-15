import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Gamepad2,
  Globe,
  Home,
  Minus,
  Music2,
  Pause,
  Play,
  Plus,
  Tv,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  inferGamepadProfileForUrl,
  WEB_GAMES,
  type GamepadProfile,
  type SessionState,
  type VideoTrack,
} from '@yuno/protocol';

interface TvRemoteViewProps {
  activeApp: string;
  session: SessionState | null;
  recentTracks: VideoTrack[];
  onOpenApp: (
    appId: 'home' | 'youtube' | 'ytmusic' | 'games' | 'web',
    url?: string,
  ) => void;
  onLaunchWebGame?: (url: string, profile: GamepadProfile) => void;
  onPlayTrack: (track: VideoTrack) => void;
  onDpad: (key: 'up' | 'down' | 'left' | 'right' | 'enter' | 'back') => void;
  onPlay: () => void;
  onPause: () => void;
  onSetVolume: (vol: number) => void;
  onSetMute: (muted: boolean) => void;
}

export function TvRemoteView({
  activeApp,
  session,
  recentTracks,
  onOpenApp,
  onLaunchWebGame,
  onPlayTrack,
  onDpad,
  onPlay,
  onPause,
  onSetVolume,
  onSetMute,
}: TvRemoteViewProps) {
  const [webInputOpen, setWebInputOpen] = useState(false);
  const [customUrl, setCustomUrl] = useState('');
  const holdDelayRef = useRef<number | null>(null);
  const holdIntervalRef = useRef<number | null>(null);

  const stopHold = () => {
    if (holdDelayRef.current !== null) {
      window.clearTimeout(holdDelayRef.current);
      holdDelayRef.current = null;
    }
    if (holdIntervalRef.current !== null) {
      window.clearInterval(holdIntervalRef.current);
      holdIntervalRef.current = null;
    }
  };

  useEffect(() => {
    return () => stopHold();
  }, []);

  const startDpadHold = (key: 'up' | 'down' | 'left' | 'right') => {
    stopHold();
    onDpad(key);
    holdDelayRef.current = window.setTimeout(() => {
      holdIntervalRef.current = window.setInterval(() => {
        onDpad(key);
      }, 150);
    }, 260);
  };

  const playback = session?.playback;
  const hasPlayable = Boolean(
    playback?.currentItem || (session?.queue?.length ?? 0) > 0,
  );
  const isPlaying =
    Boolean(playback?.currentItem) && playback?.status === 'PLAYING';
  const currentVol = playback?.volume ?? 80;
  const isMuted = Boolean(playback?.muted);

  const stepVolume = (delta: number) => {
    const next = Math.max(0, Math.min(100, currentVol + delta));
    onSetVolume(next);
  };

  const handleOpenCustomUrl = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = customUrl.trim();
    if (!trimmed) return;
    const normalized = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const inferredProfile = inferGamepadProfileForUrl(normalized);
    if (onLaunchWebGame) {
      onLaunchWebGame(normalized, inferredProfile);
    } else {
      onOpenApp('web', normalized);
    }
    setCustomUrl('');
    setWebInputOpen(false);
  };

  const apps: Array<{
    id: 'youtube' | 'ytmusic' | 'games';
    label: string;
    subtitle: string;
    accent: string;
    icon: typeof Tv;
    iconColor: string;
  }> = [
    {
      id: 'youtube',
      label: 'YouTube',
      subtitle: 'Watch videos & live streams',
      accent: 'from-[#FF0033]/25 to-[#FF0033]/5 border-[#FF0033]/35',
      icon: Tv,
      iconColor: 'text-[#FF0033]',
    },
    {
      id: 'ytmusic',
      label: 'YT Music',
      subtitle: 'Music & playlists on TV',
      accent: 'from-rose-500/20 to-rose-500/5 border-rose-500/30',
      icon: Music2,
      iconColor: 'text-rose-400',
    },
    {
      id: 'games',
      label: 'Arcade',
      subtitle: 'Play with phone D-Pad',
      accent: 'from-emerald-500/20 to-emerald-500/5 border-emerald-500/30',
      icon: Gamepad2,
      iconColor: 'text-emerald-400',
    },
  ];

  return (
    <div className="yuno-fade-in flex flex-1 flex-col overflow-y-auto px-4 pb-5 pt-2 md:px-6">
      {/* MOBILE: Full-height Vertical Handheld TV Remote */}
      <div className="mx-auto flex w-full max-w-[360px] flex-1 flex-col items-center gap-4 rounded-[42px] border border-white/10 bg-gradient-to-b from-[#18181E] to-[#101014] px-5 py-6 shadow-[0_24px_60px_rgba(0,0,0,0.7)] md:hidden">
        {/* D-Pad Wheel */}
        <div className="relative flex h-[252px] w-[252px] shrink-0 touch-none select-none items-center justify-center rounded-full border border-white/10 bg-[#22222A] shadow-inner">
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              startDpadHold('up');
            }}
            onPointerUp={stopHold}
            onPointerLeave={stopHold}
            onPointerCancel={stopHold}
            className="yuno-dpad-key absolute inset-x-0 top-2.5 mx-auto flex h-14 w-16 touch-none select-none items-center justify-center rounded-full text-zinc-300 hover:text-white"
            aria-label="Up"
          >
            <ChevronUp className="h-8 w-8" />
          </button>

          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              startDpadHold('down');
            }}
            onPointerUp={stopHold}
            onPointerLeave={stopHold}
            onPointerCancel={stopHold}
            className="yuno-dpad-key absolute inset-x-0 bottom-2.5 mx-auto flex h-14 w-16 touch-none select-none items-center justify-center rounded-full text-zinc-300 hover:text-white"
            aria-label="Down"
          >
            <ChevronDown className="h-8 w-8" />
          </button>

          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              startDpadHold('left');
            }}
            onPointerUp={stopHold}
            onPointerLeave={stopHold}
            onPointerCancel={stopHold}
            className="yuno-dpad-key absolute inset-y-0 left-2.5 my-auto flex h-16 w-14 touch-none select-none items-center justify-center rounded-full text-zinc-300 hover:text-white"
            aria-label="Left"
          >
            <ChevronLeft className="h-8 w-8" />
          </button>

          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              startDpadHold('right');
            }}
            onPointerUp={stopHold}
            onPointerLeave={stopHold}
            onPointerCancel={stopHold}
            className="yuno-dpad-key absolute inset-y-0 right-2.5 my-auto flex h-16 w-14 touch-none select-none items-center justify-center rounded-full text-zinc-300 hover:text-white"
            aria-label="Right"
          >
            <ChevronRight className="h-8 w-8" />
          </button>

          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              onDpad('enter');
            }}
            className="yuno-press flex h-[100px] w-[100px] touch-manipulation items-center justify-center rounded-full border border-white/15 bg-[#2D2D37] text-base font-semibold tracking-wider text-white shadow-lg active:bg-[#FF0033]"
            aria-label="OK"
          >
            {activeApp === 'games' ? 'PLAY' : 'OK'}
          </button>
        </div>

        {/* Horizontal Action Rows (Back·Home·Mute / Play / Volume) */}
        <div className="flex min-h-[188px] w-full flex-1 flex-col justify-center gap-3">
          {/* Row 1: Back · Home · Mute */}
          <div className="grid w-full flex-1 max-h-[72px] min-h-[56px] grid-cols-3 gap-3">
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                onDpad('back');
              }}
              className="yuno-press flex touch-manipulation items-center justify-center gap-1.5 rounded-2xl border border-white/10 bg-[#202027] text-zinc-200 hover:bg-[#282832] hover:text-white"
              aria-label="Back"
            >
              <Undo2 className="h-5 w-5" />
              <span className="text-xs font-medium text-zinc-400">Back</span>
            </button>

            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                onOpenApp('home');
              }}
              className={`yuno-press flex touch-manipulation items-center justify-center gap-1.5 rounded-2xl border transition ${
                activeApp === 'home'
                  ? 'border-[#FF0033]/50 bg-[#FF0033]/20 text-white'
                  : 'border-white/10 bg-[#202027] text-zinc-200 hover:bg-[#282832] hover:text-white'
              }`}
              aria-label="Home OS"
            >
              <Home className="h-5 w-5" />
              <span className="text-xs font-medium text-zinc-400">Home</span>
            </button>

            <button
              type="button"
              onClick={() => onSetMute(!isMuted)}
              className={`yuno-press flex items-center justify-center gap-1.5 rounded-2xl border transition ${
                isMuted
                  ? 'border-[#FF0033]/50 bg-[#FF0033]/20 text-[#FF2A4B]'
                  : 'border-white/10 bg-[#202027] text-zinc-200 hover:bg-[#282832] hover:text-white'
              }`}
              aria-label={isMuted ? 'Unmute' : 'Mute'}
            >
              {isMuted ? (
                <VolumeX className="h-5 w-5" />
              ) : (
                <Volume2 className="h-5 w-5" />
              )}
              <span className="text-xs font-medium text-zinc-400">
                {isMuted ? 'Muted' : 'Mute'}
              </span>
            </button>
          </div>

          {/* Row 2: Play / Pause */}
          <button
            type="button"
            disabled={!hasPlayable}
            onClick={isPlaying ? onPause : onPlay}
            className="yuno-press flex w-full flex-1 max-h-[72px] min-h-[56px] items-center justify-center gap-2.5 rounded-2xl border border-white/10 bg-[#202027] text-base font-medium text-white hover:bg-[#282832] disabled:cursor-not-allowed disabled:opacity-40"
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? (
              <>
                <Pause className="h-5 w-5 fill-current text-[#FF0033]" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="h-5 w-5 fill-current" />
                <span>Play</span>
              </>
            )}
          </button>

          {/* Row 3: Volume Bar */}
          <div className="flex w-full flex-1 max-h-[72px] min-h-[56px] items-center overflow-hidden rounded-2xl border border-white/10 bg-[#202027]">
            <button
              type="button"
              onClick={() => stepVolume(-8)}
              className="yuno-press flex h-full w-20 items-center justify-center text-zinc-200 hover:bg-white/5 hover:text-white"
              aria-label="Volume Down"
            >
              <Minus className="h-5 w-5" />
            </button>
            <div className="flex-1 text-center font-mono text-sm text-zinc-300">
              {isMuted ? 'MUTED' : `VOL ${currentVol}%`}
            </div>
            <button
              type="button"
              onClick={() => stepVolume(8)}
              className="yuno-press flex h-full w-20 items-center justify-center text-zinc-200 hover:bg-white/5 hover:text-white"
              aria-label="Volume Up"
            >
              <Plus className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* App Shortcuts (2x2 large ergonomic tiles) */}
        <div className="grid w-full shrink-0 grid-cols-2 gap-2.5 border-t border-white/5 pt-4">
          {apps.map((app) => {
            const Icon = app.icon;
            const isActive = activeApp === app.id;
            return (
              <button
                key={app.id}
                type="button"
                onClick={() => onOpenApp(app.id)}
                className={`yuno-press flex h-14 items-center justify-center gap-2.5 rounded-2xl border px-3 text-sm font-medium transition ${
                  isActive
                    ? 'border-[#FF0033]/50 bg-[#FF0033]/15 text-white'
                    : 'border-white/5 bg-[#19191F] text-zinc-300 hover:bg-[#22222A] hover:text-white'
                }`}
              >
                <Icon className={`h-5 w-5 shrink-0 ${isActive ? 'text-[#FF0033]' : ''}`} />
                <span className="truncate">{app.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setWebInputOpen((v) => !v)}
            className={`yuno-press flex h-14 items-center justify-center gap-2.5 rounded-2xl border px-3 text-sm font-medium transition ${
              webInputOpen || activeApp === 'web'
                ? 'border-[#FF0033]/50 bg-[#FF0033]/15 text-white'
                : 'border-white/5 bg-[#19191F] text-zinc-300 hover:bg-[#22222A] hover:text-white'
            }`}
          >
            <Globe className="h-5 w-5 shrink-0" />
            <span>Web</span>
          </button>
        </div>

        {webInputOpen && (
          <form onSubmit={handleOpenCustomUrl} className="yuno-slide-up flex w-full gap-2">
            <input
              type="text"
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              placeholder="https://..."
              autoFocus
              className="min-w-0 flex-1 rounded-2xl border border-white/10 bg-[#0A0A0C] px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:border-[#FF0033] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!customUrl.trim()}
              className="yuno-press rounded-2xl bg-[#FF0033] px-3.5 py-2 text-xs font-medium text-white disabled:opacity-40"
            >
              Go
            </button>
          </form>
        )}

        {/* Quick Web Games Strip */}
        <div className="w-full pt-1">
          <div className="mb-2 flex items-center justify-between px-0.5">
            <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-400">
              Web Games
            </span>
            <span className="text-[10px] text-zinc-500">Auto Gamepad</span>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
            {WEB_GAMES.map((game) => {
              let faviconUrl = game.iconUrl ?? '';
              if (!game.nativeGameId && !faviconUrl) {
                try {
                  faviconUrl = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(
                    new URL(game.url).hostname,
                  )}&sz=64`;
                } catch {
                  // ignore
                }
              }
              return (
                <button
                  key={game.id}
                  type="button"
                  onClick={() => {
                    if (game.nativeGameId) {
                      onOpenApp('games', game.nativeGameId);
                      return;
                    }
                    if (onLaunchWebGame) {
                      onLaunchWebGame(game.url, game.profile);
                    } else {
                      onOpenApp('web', game.url);
                    }
                  }}
                  className={`yuno-press flex shrink-0 items-center gap-2.5 rounded-2xl border bg-gradient-to-br px-3.5 py-2.5 text-left ${game.accent}`}
                >
                  {faviconUrl && (
                    <img
                      src={faviconUrl}
                      alt=""
                      className="h-5 w-5 shrink-0 rounded-md object-contain"
                    />
                  )}
                  <div className="flex flex-col">
                    <span className="text-xs font-semibold text-white">{game.title}</span>
                    <span className="mt-0.5 text-[10px] uppercase tracking-wider text-zinc-300">
                      {game.nativeGameId ? game.profile : `Web · ${game.profile}`}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* DESKTOP: Clone of TV Home OS (no touch D-Pad on desktop) */}
      <div className="mx-auto hidden w-full max-w-4xl flex-1 flex-col justify-between gap-6 py-4 md:flex">
        <div className="flex flex-col gap-6">
          {/* Apps Grid (mirrors TV IdleView) */}
          <div>
            <div className="mb-3 text-xs font-semibold uppercase tracking-[0.2em] text-zinc-400">
              Apps
            </div>
            <div className="grid grid-cols-3 gap-4">
              {apps.map((app) => {
                const Icon = app.icon;
                const isActive = activeApp === app.id;
                return (
                  <button
                    key={app.id}
                    type="button"
                    onClick={() => onOpenApp(app.id)}
                    className={`yuno-press flex flex-col items-start justify-between rounded-3xl border bg-gradient-to-br p-5 text-left transition ${app.accent} ${
                      isActive ? 'ring-2 ring-white' : 'hover:opacity-95'
                    }`}
                  >
                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-black/35">
                      <Icon className={`h-6 w-6 ${app.iconColor}`} />
                    </div>
                    <div className="mt-4">
                      <div className="text-base font-semibold text-white">
                        {app.label}
                      </div>
                      <div className="mt-0.5 text-xs text-zinc-300">
                        {app.subtitle}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Web Games Grid */}
          <div>
            <div className="mb-3 text-xs font-semibold uppercase tracking-[0.2em] text-zinc-400">
              Web Games
            </div>
            <div className="grid grid-cols-3 gap-3 lg:grid-cols-6">
              {WEB_GAMES.map((game) => {
                let faviconUrl = game.iconUrl ?? '';
                if (!game.nativeGameId && !faviconUrl) {
                  try {
                    faviconUrl = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(
                      new URL(game.url).hostname,
                    )}&sz=64`;
                  } catch {
                    // ignore
                  }
                }
                return (
                  <button
                    key={game.id}
                    type="button"
                    onClick={() => {
                      if (game.nativeGameId) {
                        onOpenApp('games', game.nativeGameId);
                        return;
                      }
                      if (onLaunchWebGame) {
                        onLaunchWebGame(game.url, game.profile);
                      } else {
                        onOpenApp('web', game.url);
                      }
                    }}
                    className={`yuno-press flex flex-col justify-between rounded-2xl border bg-gradient-to-br p-3.5 text-left ${game.accent}`}
                  >
                    <div className="flex items-center gap-2">
                      {faviconUrl && (
                        <img
                          src={faviconUrl}
                          alt=""
                          className="h-5 w-5 shrink-0 rounded-md object-contain"
                        />
                      )}
                      <div className="text-sm font-semibold text-white">{game.title}</div>
                    </div>
                    <div className="mt-1.5 text-[10px] uppercase tracking-wider text-zinc-300">
                      {game.nativeGameId ? game.profile : `Web · ${game.profile}`}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Open Web URL on TV */}
          <form onSubmit={handleOpenCustomUrl} className="flex gap-2.5">
            <div className="flex flex-1 items-center gap-2.5 rounded-2xl border border-white/10 bg-[#141418] px-4 py-2.5">
              <Globe className="h-4 w-4 shrink-0 text-zinc-500" />
              <input
                type="text"
                value={customUrl}
                onChange={(e) => setCustomUrl(e.target.value)}
                placeholder="Open any web URL on TV…"
                className="min-w-0 flex-1 bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={!customUrl.trim()}
              className="yuno-press rounded-2xl bg-[#FF0033] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#FF2A4B] disabled:opacity-40"
            >
              Open on TV
            </button>
          </form>

          {/* Continue Watching (mirrors TV IdleView) */}
          {recentTracks.length > 0 && (
            <div>
              <div className="mb-3 text-xs font-semibold uppercase tracking-[0.2em] text-zinc-400">
                Continue Watching
              </div>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {recentTracks.slice(0, 4).map((track) => (
                  <button
                    key={track.videoId}
                    type="button"
                    onClick={() => onPlayTrack(track)}
                    className="group yuno-press overflow-hidden rounded-2xl border border-white/10 bg-[#141418] text-left hover:border-white/25"
                  >
                    <div className="relative aspect-video w-full bg-black">
                      <img
                        src={track.thumbnailUrl}
                        alt={track.title}
                        className="h-full w-full object-cover"
                      />
                      <div className="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 transition group-hover:opacity-100">
                        <Play className="h-7 w-7 fill-white text-white" />
                      </div>
                    </div>
                    <div className="p-2.5">
                      <div className="line-clamp-1 text-xs font-medium text-white">
                        {track.title}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-zinc-400">
                        {track.channelTitle}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Desktop Quick Playback Strip */}
        <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-[#141418] px-4 py-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenApp('home')}
              className={`yuno-press flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium ${
                activeApp === 'home'
                  ? 'bg-[#FF0033] text-white'
                  : 'bg-[#1E1E24] text-zinc-300 hover:text-white'
              }`}
            >
              <Home className="h-3.5 w-3.5" />
              <span>Home OS</span>
            </button>
            <button
              type="button"
              onClick={isPlaying ? onPause : onPlay}
              className="yuno-press flex items-center gap-1.5 rounded-xl bg-[#1E1E24] px-3 py-1.5 text-xs font-medium text-white hover:bg-white/10"
            >
              {isPlaying ? (
                <Pause className="h-3.5 w-3.5 fill-current text-[#FF0033]" />
              ) : (
                <Play className="h-3.5 w-3.5 fill-current" />
              )}
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onSetMute(!isMuted)}
              className="yuno-press flex h-8 w-8 items-center justify-center rounded-xl bg-[#1E1E24] text-zinc-300 hover:text-white"
              aria-label={isMuted ? 'Unmute' : 'Mute'}
            >
              {isMuted ? (
                <VolumeX className="h-4 w-4 text-[#FF2A4B]" />
              ) : (
                <Volume2 className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => stepVolume(-8)}
              className="yuno-press flex h-8 w-8 items-center justify-center rounded-xl bg-[#1E1E24] text-zinc-300 hover:text-white"
              aria-label="Volume Down"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="w-10 text-center font-mono text-xs text-zinc-300">
              {isMuted ? '0%' : `${currentVol}%`}
            </span>
            <button
              type="button"
              onClick={() => stepVolume(8)}
              className="yuno-press flex h-8 w-8 items-center justify-center rounded-xl bg-[#1E1E24] text-zinc-300 hover:text-white"
              aria-label="Volume Up"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
