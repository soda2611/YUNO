import { useEffect, useRef, useState } from 'react';
import { Loader2, Volume2 } from 'lucide-react';
import type { LibrarySnapshot, OverlayPayload, SessionState, VideoTrack } from '@yuno/protocol';
import { CompositePlaybackAdapter } from './player/CompositePlaybackAdapter';
import type { PlaybackAdapter } from './player/PlaybackAdapter';
import {
  getScreenRoomId,
  loadCachedScreenSession,
  saveCachedScreenLibrary,
  saveCachedScreenSession,
} from './store/localStorage';
import { ArcadeView } from './views/ArcadeView';
import type { GameInputPacket } from './views/games/types';
import { IdleView } from './views/IdleView';
import { OverlayHud } from './views/OverlayHud';
import { ScreenWsClient } from './ws/screenClient';

export function App() {
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const adapterRef = useRef<PlaybackAdapter | null>(null);
  const wsRef = useRef<ScreenWsClient | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const volumeRef = useRef<number>(80);
  const sessionRef = useRef<SessionState | null>(null);
  const dpadSeqRef = useRef<number>(0);
  const gameInputSeqRef = useRef<number>(0);

  const [session, setSession] = useState<SessionState | null>(
    () => loadCachedScreenSession()?.state ?? null,
  );
  sessionRef.current = session;
  const [coreConnected, setCoreConnected] = useState(false);
  const [overlay, setOverlay] = useState<OverlayPayload | null>(null);
  const [overlayVisible, setOverlayVisible] = useState(false);
  const [autoplayMutedBanner, setAutoplayMutedBanner] = useState(false);
  const [arcadeOpen, setArcadeOpen] = useState<boolean>(
    () => new URLSearchParams(window.location.search).get('app') === 'games',
  );
  const [arcadeGame, setArcadeGame] = useState<string | null>(
    () => new URLSearchParams(window.location.search).get('game'),
  );
  const [lastDpad, setLastDpad] = useState<{
    key: 'up' | 'down' | 'left' | 'right' | 'enter' | 'back';
    seq: number;
  } | null>(null);
  const [lastGameInput, setLastGameInput] = useState<GameInputPacket | null>(null);

  const triggerOverlay = (payload: OverlayPayload) => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    setOverlay(payload);
    setOverlayVisible(payload.visible);
    if (payload.visible && payload.autoHideMs > 0) {
      hideTimerRef.current = window.setTimeout(() => {
        setOverlayVisible(false);
        hideTimerRef.current = null;
      }, payload.autoHideMs);
    }
  };

  useEffect(() => {
    const adapter = new CompositePlaybackAdapter();
    adapterRef.current = adapter;
    const isExtensionManaged =
      new URLSearchParams(window.location.search).get('ext') === '1';

    const handleCoreMessage = (msg: {
      type: string;
      payload: unknown;
    }) => {
      switch (msg.type) {
        case 'screen.state_sync': {
          const state = (msg.payload as { state: SessionState }).state;
          setSession(state);
          saveCachedScreenSession(state);
          volumeRef.current = state.playback.volume;
          if (state.playback.status === 'IDLE') {
            setOverlayVisible(false);
            setAutoplayMutedBanner(false);
          }
          break;
        }
        case 'library.updated': {
          const lib = (msg.payload as { library?: LibrarySnapshot })?.library;
          if (lib) {
            saveCachedScreenLibrary(lib);
          }
          break;
        }
        case 'screen.load':
          setAutoplayMutedBanner(false);
          adapter.load(
            msg.payload as Parameters<PlaybackAdapter['load']>[0],
          );
          break;
        case 'screen.play':
          adapter.play();
          break;
        case 'screen.pause':
          adapter.pause();
          break;
        case 'screen.seek':
          adapter.seek((msg.payload as { positionSec: number }).positionSec);
          break;
        case 'screen.set_volume': {
          const p = msg.payload as { volume: number; muted: boolean };
          adapter.setVolume(p.volume, p.muted);
          break;
        }
        case 'screen.set_playback_rate':
          adapter.setPlaybackRate?.((msg.payload as { rate: number }).rate);
          break;
        case 'screen.set_captions':
          adapter.setCaptions?.((msg.payload as { enabled: boolean }).enabled);
          break;
        case 'screen.set_aspect_mode':
          adapter.setAspectMode?.(
            (msg.payload as { mode: 'contain' | 'cover' }).mode,
          );
          break;
        case 'screen.seek_live':
          adapter.seekLive?.();
          break;
        case 'screen.open_app': {
          const p = msg.payload as { appId: string; url?: string };
          if (p.appId === 'games') {
            setArcadeGame(p.url ?? null);
            setArcadeOpen(true);
          } else if (p.appId === 'home') {
            setArcadeGame(null);
            setArcadeOpen(false);
          } else if (!isExtensionManaged) {
            if (p.appId === 'youtube') {
              window.location.href = 'https://www.youtube.com/';
            } else if (p.appId === 'ytmusic') {
              window.location.href = 'https://music.youtube.com/';
            } else if (p.appId === 'web' && p.url && /^https?:\/\//i.test(p.url)) {
              window.location.href = p.url;
            }
          }
          break;
        }
        case 'screen.dpad': {
          const p = msg.payload as {
            key: 'up' | 'down' | 'left' | 'right' | 'enter' | 'back';
          };
          dpadSeqRef.current += 1;
          setLastDpad({ key: p.key, seq: dpadSeqRef.current });
          break;
        }
        case 'screen.game_input': {
          const p = msg.payload as Omit<GameInputPacket, 'seq'>;
          gameInputSeqRef.current += 1;
          setLastGameInput({ ...p, seq: gameInputSeqRef.current });
          break;
        }
        case 'screen.stop':
          adapter.stop();
          setOverlayVisible(false);
          setAutoplayMutedBanner(false);
          break;
        case 'screen.overlay':
          triggerOverlay(msg.payload as OverlayPayload);
          break;
      }
    };

    const ws = isExtensionManaged
      ? null
      : new ScreenWsClient({
          onOpen: () => {
            setCoreConnected(true);
            if (playerContainerRef.current) {
              ws?.send('screen.ready', {
                playerApiLoaded: true,
                viewport: {
                  width: window.innerWidth,
                  height: window.innerHeight,
                },
              });
            }
          },
          onClose: () => {
            setCoreConnected(false);
          },
          onMessage: (msg) => handleCoreMessage(msg),
        });
    wsRef.current = ws;

    const sendEvent = (type: 'screen.ready' | 'screen.player_state' | 'screen.telemetry' | 'screen.player_error', payload: unknown) => {
      if (ws) {
        ws.send(type, payload as never);
      } else if (isExtensionManaged) {
        window.postMessage(
          { channel: 'yuno-screen-to-ext', type, payload },
          window.location.origin,
        );
      }
    };

    if (playerContainerRef.current) {
      void adapter.mount(playerContainerRef.current, {
        onReady: ({ viewport }) => {
          sendEvent('screen.ready', { playerApiLoaded: true, viewport });
        },
        onStateChange: (ev) => {
          sendEvent('screen.player_state', ev);
          if (ev.ytState === 1) {
            if (hideTimerRef.current === null) {
              hideTimerRef.current = window.setTimeout(() => {
                setOverlayVisible(false);
                hideTimerRef.current = null;
              }, 3500);
            }
          }
        },
        onTelemetry: (data) => {
          sendEvent('screen.telemetry', data);
        },
        onError: (err) => {
          sendEvent('screen.player_error', err);
        },
        onAutoplayMuted: () => {
          setAutoplayMutedBanner(true);
        },
      });
    }

    let extPollTimer: number | null = null;
    const onWindowMessage = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      if (ev.data?.channel === 'yuno-ext-to-screen' && ev.data?.msg) {
        setCoreConnected(true);
        handleCoreMessage(ev.data.msg);
      }
    };

    if (isExtensionManaged) {
      window.addEventListener('message', onWindowMessage);
      window.postMessage(
        { channel: 'yuno-screen-to-ext-hello' },
        window.location.origin,
      );
      extPollTimer = window.setInterval(() => {
        window.postMessage(
          { channel: 'yuno-screen-to-ext-hello' },
          window.location.origin,
        );
      }, 4000);
    } else {
      ws?.start();
    }

    const handleUnmuteGesture = () => {
      setAutoplayMutedBanner((prev) => {
        if (prev) {
          adapter.unmuteFromUserGesture?.(volumeRef.current);
        }
        return false;
      });
    };

    const toggleFullscreen = () => {
      try {
        if (document.fullscreenElement) {
          void document.exitFullscreen();
        } else {
          void document.documentElement.requestFullscreen();
        }
      } catch {
        // ignore if unsupported
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'Enter' || e.key.toLowerCase() === 'm') {
        handleUnmuteGesture();
      } else if (e.key.toLowerCase() === 'f') {
        toggleFullscreen();
      }
    };

    const handleFlush = () => {
      if (sessionRef.current) {
        saveCachedScreenSession(sessionRef.current);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('pagehide', handleFlush);
    window.addEventListener('beforeunload', handleFlush);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('pagehide', handleFlush);
      window.removeEventListener('beforeunload', handleFlush);
      window.removeEventListener('message', onWindowMessage);
      if (extPollTimer !== null) {
        window.clearInterval(extPollTimer);
      }
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
      }
      ws?.stop();
      adapter.destroy();
    };
  }, []);

  const hasActiveMedia =
    session !== null &&
    session.playback.currentItem !== null &&
    session.playback.status !== 'IDLE' &&
    session.playback.status !== 'SCREEN_DISCONNECTED';

  const isAdBreak =
    hasActiveMedia && session?.playback.status === 'AD_BREAK';

  const isPlayingContent =
    hasActiveMedia && session?.playback.status === 'PLAYING';

  const isLoadingContent =
    hasActiveMedia && session?.playback.status === 'LOADING';

  const isPlayingClean =
    isPlayingContent &&
    !overlayVisible;

  const handleScreenUnmuteClick = () => {
    if (!autoplayMutedBanner) return;
    adapterRef.current?.unmuteFromUserGesture?.(volumeRef.current);
    setAutoplayMutedBanner(false);
  };

  const sendScreenCommand = (type: string, payload: unknown) => {
    const isExt = new URLSearchParams(window.location.search).get('ext') === '1';
    if (isExt) {
      window.postMessage(
        { channel: 'yuno-screen-to-ext-cmd', commandType: type, payload },
        window.location.origin,
      );
      return;
    }
    const roomId = getScreenRoomId();
    const qs = roomId ? `?roomId=${encodeURIComponent(roomId)}` : '';
    void fetch(`/api/screen/command${qs}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, payload }),
    }).catch(() => {});
  };

  const handleOpenApp = (appId: 'youtube' | 'ytmusic' | 'games') => {
    if (appId === 'games') {
      setArcadeOpen(true);
    }
    sendScreenCommand('cmd.open_app', { appId });
  };

  const handlePlayTrack = (track: VideoTrack) => {
    sendScreenCommand('cmd.play_now', { track });
  };

  return (
    <div
      onClick={handleScreenUnmuteClick}
      className={`relative h-full w-full overflow-hidden bg-[#0A0A0C] ${
        isPlayingClean && !autoplayMutedBanner ? 'cursor-none' : ''
      }`}
    >
      {/* Underlying PlaybackAdapter surface (never receives stray hover/focus except during ads) */}
      <div
        ref={playerContainerRef}
        className={`absolute inset-0 h-full w-full transition-opacity duration-300 ${
          !hasActiveMedia
            ? 'opacity-0 pointer-events-none'
            : isAdBreak
              ? 'opacity-100 pointer-events-auto'
              : 'opacity-100 pointer-events-none'
        }`}
      />

      {/* Sleek YUNO Loading Transition while buffering initial video */}
      <div
        className={`pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-[#0A0A0C] transition-all duration-300 ease-out ${
          isLoadingContent && session?.playback.currentItem
            ? 'opacity-100 scale-100'
            : 'opacity-0 scale-[1.02]'
        }`}
      >
        {session?.playback.currentItem && (
          <>
            <img
              src={session.playback.currentItem.track.thumbnailUrl}
              alt=""
              className="absolute inset-0 h-full w-full scale-105 object-cover opacity-25 blur-2xl"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0A0A0C] via-[#0A0A0C]/60 to-[#0A0A0C]/80" />
            <div className="relative z-10 flex max-w-2xl flex-col items-center px-8 text-center">
              <Loader2 className="h-12 w-12 animate-spin text-[#FF0033]" />
              <h2 className="mt-6 line-clamp-2 text-3xl font-semibold tracking-tight text-white">
                {session.playback.currentItem.track.title}
              </h2>
              <p className="mt-2 text-lg text-zinc-300">
                {session.playback.currentItem.track.channelTitle}
              </p>
            </div>
          </>
        )}
      </div>

      {/* TV IDLE Canvas / Home OS / Arcade */}
      <div
        className={`absolute inset-0 z-10 transition-all duration-300 ease-out ${
          !hasActiveMedia
            ? 'opacity-100 scale-100 pointer-events-auto'
            : 'opacity-0 scale-[0.985] pointer-events-none'
        }`}
      >
        {arcadeOpen ? (
          <div className="yuno-view-enter h-full w-full">
            <ArcadeView
              lastDpad={lastDpad}
              lastGameInput={lastGameInput}
              initialGame={arcadeGame}
              onExit={() => {
                setArcadeGame(null);
                setArcadeOpen(false);
                sendScreenCommand('cmd.open_app', { appId: 'home' });
              }}
              onSelectProfile={(profile) => {
                sendScreenCommand('cmd.set_gamepad_profile', { profile });
              }}
              onLaunchWebGame={(url, profile) => {
                setArcadeGame(null);
                setArcadeOpen(false);
                sendScreenCommand('cmd.set_gamepad_profile', { profile });
                sendScreenCommand('cmd.open_app', { appId: 'web', url });
              }}
            />
          </div>
        ) : (
          <IdleView
            session={session}
            coreConnected={coreConnected}
            lastDpad={lastDpad}
            onOpenApp={handleOpenApp}
            onPlayTrack={handlePlayTrack}
            onFetchQrSvg={() => wsRef.current?.fetchQrSvg() ?? Promise.resolve('')}
            onRotateCode={async () => {
              if (wsRef.current) {
                const next = await wsRef.current.rotatePairingCode();
                if (next) setSession(next);
              } else {
                window.postMessage(
                  { channel: 'yuno-screen-to-ext-rotate', rotate: true },
                  window.location.origin,
                );
              }
            }}
            onRefreshPairing={async () => {
              if (wsRef.current) {
                const next = await wsRef.current.refreshState();
                if (next) setSession(next);
              } else {
                window.postMessage(
                  { channel: 'yuno-screen-to-ext-rotate', rotate: false },
                  window.location.origin,
                );
              }
            }}
          />
        )}
      </div>

      {/* Autoplay muted fallback pill */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          handleScreenUnmuteClick();
        }}
        className={`absolute left-1/2 top-8 z-30 flex -translate-x-1/2 items-center gap-2.5 rounded-full border border-[#FF0033]/50 bg-[#141418]/95 px-5 py-2.5 text-sm font-medium text-white shadow-2xl transition-all duration-200 ease-out hover:bg-[#FF0033] ${
          hasActiveMedia && autoplayMutedBanner
            ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto'
            : 'opacity-0 -translate-y-2 scale-95 pointer-events-none'
        }`}
      >
        <Volume2 className="h-4 w-4 text-[#FF0033]" />
        <span>Click anywhere to unmute</span>
      </button>

      {/* TV Transient OVERLAY HUD */}
      {session && hasActiveMedia && (
        <OverlayHud
          session={session}
          overlay={overlay}
          visible={
            overlayVisible ||
            session.playback.status === 'PAUSED' ||
            session.playback.status === 'LOADING' ||
            session.playback.status === 'ERROR'
          }
        />
      )}
    </div>
  );
}

export default App;
