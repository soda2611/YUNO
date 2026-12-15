import { useEffect, useRef, useState } from 'react';
import { inferWebGameFromUrl, type GamepadProfile } from '@yuno/protocol';
import { Home, Library, Search, Tv } from 'lucide-react';
import { AdaptiveGamepad } from './components/AdaptiveGamepad';
import { ChannelSheet } from './components/ChannelSheet';
import { MiniPlayerBar } from './components/MiniPlayerBar';
import {
  measureMorphRect,
  PlayerMorphOverlay,
  type PlayerMorphState,
} from './components/PlayerMorphOverlay';
import { StatusModal } from './components/StatusModal';
import { useAnimatedPresence } from './hooks/useAnimatedPresence';
import { useYunoSession } from './store/useYunoSession';
import { DiscoverView } from './views/DiscoverView';
import { LibraryView } from './views/LibraryView';
import { NowPlayingSheet } from './views/NowPlayingSheet';
import { PairView } from './views/PairView';
import { TvRemoteView } from './views/TvRemoteView';

type Tab = 'home' | 'library';

const TAB_ORDER: Record<Tab, number> = {
  home: 0,
  library: 1,
};

export function App() {
  const yuno = useYunoSession();
  const [tab, setTab] = useState<Tab>('home');
  const [tabDir, setTabDir] = useState<'left' | 'right' | null>(null);

  const [searchOpen, setSearchOpen] = useState(false);
  const [activeGameId, setActiveGameId] = useState<string | null>(null);

  const switchTab = (next: Tab) => {
    if (next === tab) return;
    setTabDir(TAB_ORDER[next] > TAB_ORDER[tab] ? 'right' : 'left');
    setSearchOpen(false);
    setTab(next);
  };
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [activeChannel, setActiveChannel] = useState<{
    channelId: string;
    title: string;
    thumbnailUrl?: string;
  } | null>(null);
  const lastToastRef = useRef(yuno.toast);
  if (yuno.toast) lastToastRef.current = yuno.toast;
  const toastPresence = useAnimatedPresence(Boolean(yuno.toast), 220);
  const activeToast = yuno.toast ?? lastToastRef.current;

  const miniBarRef = useRef<HTMLDivElement | null>(null);
  const miniArtRef = useRef<HTMLDivElement | null>(null);
  const sheetArtRef = useRef<HTMLDivElement | null>(null);
  const morphTimerRef = useRef<number | null>(null);
  const expandRafRef = useRef<number | null>(null);
  const [morphState, setMorphState] = useState<PlayerMorphState | null>(null);

  useEffect(() => {
    return () => {
      if (morphTimerRef.current !== null) {
        window.clearTimeout(morphTimerRef.current);
      }
      if (expandRafRef.current !== null) {
        window.cancelAnimationFrame(expandRafRef.current);
      }
    };
  }, []);

  const startMorph = (nextMorph: PlayerMorphState | null) => {
    if (morphTimerRef.current !== null) {
      window.clearTimeout(morphTimerRef.current);
      morphTimerRef.current = null;
    }
    if (!nextMorph) {
      setMorphState(null);
      return;
    }
    setMorphState(nextMorph);
    morphTimerRef.current = window.setTimeout(() => {
      morphTimerRef.current = null;
      setMorphState(null);
    }, 420);
  };

  const prefersReducedMotion = () =>
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const getFullScreenRect = () => ({
    top: 0,
    left: 0,
    width: window.innerWidth,
    height: window.innerHeight,
    borderRadius: 0,
  });

  const handleExpandPlayer = () => {
    const track = yuno.session?.playback.currentItem?.track;
    const artFrom = measureMorphRect(miniArtRef.current, 12);
    const cardFrom = measureMorphRect(miniBarRef.current, 16) ?? undefined;
    setNowPlayingOpen(true);

    if (!track || !artFrom || prefersReducedMotion()) return;

    if (expandRafRef.current !== null) {
      window.cancelAnimationFrame(expandRafRef.current);
    }

    let attempts = 0;
    const waitForSheetArt = () => {
      const artTo = measureMorphRect(sheetArtRef.current, 24);
      if (artTo) {
        expandRafRef.current = null;
        startMorph({
          track,
          artFrom,
          artTo,
          cardFrom,
          cardTo: getFullScreenRect(),
          direction: 'expand',
        });
        return;
      }
      attempts += 1;
      if (attempts < 8) {
        expandRafRef.current = window.requestAnimationFrame(waitForSheetArt);
      }
    };

    expandRafRef.current = window.requestAnimationFrame(waitForSheetArt);
  };

  const handleMinimizePlayer = () => {
    if (expandRafRef.current !== null) {
      window.cancelAnimationFrame(expandRafRef.current);
      expandRafRef.current = null;
    }
    const track = yuno.session?.playback.currentItem?.track;
    const artFrom = measureMorphRect(sheetArtRef.current, 24);
    const artTo = measureMorphRect(miniArtRef.current, 12);
    const cardTo = measureMorphRect(miniBarRef.current, 16) ?? undefined;

    if (track && artFrom && artTo && !prefersReducedMotion()) {
      startMorph({
        track,
        artFrom,
        artTo,
        cardFrom: getFullScreenRect(),
        cardTo,
        direction: 'collapse',
      });
    }
    setNowPlayingOpen(false);
  };

  useEffect(() => {
    const orientation = (
      window.screen as Screen & { orientation?: { lock?: (o: string) => Promise<void> } }
    )?.orientation;
    if (orientation?.lock) {
      void orientation.lock('portrait').catch(() => {});
    }
  }, []);

  if (!yuno.isPaired) {
    return (
      <PairView
        busy={yuno.pairingBusy}
        error={yuno.pairError}
        defaultServerUrl={yuno.serverUrl}
        onPair={yuno.pairWithCode}
      />
    );
  }

  const screenOnline = yuno.session?.screenConnected ?? false;
  const activeApp = yuno.session?.activeApp ?? 'youtube';
  const isMusicMode = activeApp === 'ytmusic';
  const isYoutubeMode = activeApp === 'youtube' || isMusicMode;
  const isGameMode = activeApp === 'games' || activeApp === 'web';
  const gamepadProfile: GamepadProfile = yuno.session?.gamepadProfile ?? 'dpad';
  const resolvedGameId =
    activeApp === 'games'
      ? activeGameId ?? 'snake'
      : activeApp === 'web'
        ? activeGameId
        : null;
  const currentVideoId =
    yuno.session?.playback.currentItem?.track.videoId ?? null;

  const statusTone = !yuno.wsConnected
    ? 'border-amber-500/30 text-amber-300'
    : screenOnline
      ? currentVideoId && yuno.session?.playback.status === 'PLAYING'
        ? 'border-[#FF0033]/40 text-white'
        : 'border-white/10 text-zinc-200'
      : 'border-white/10 text-zinc-400';

  const statusLabel = !yuno.wsConnected
    ? 'Sync…'
    : screenOnline
      ? currentVideoId && yuno.session?.playback.status === 'PLAYING'
        ? 'Playing'
        : 'Ready'
      : 'Offline';

  return (
    <div className="yuno-fade-in mx-auto flex h-full w-full max-w-lg flex-col overflow-x-hidden bg-[#0A0A0C] md:max-w-3xl lg:max-w-5xl">
      {/* Top Minimal Sticky Header (hidden in full-screen Gamepad mode) */}
      {!isGameMode && (
        <header className="sticky top-0 z-20 flex shrink-0 items-center justify-between gap-2 bg-[#0A0A0C]/90 px-3 pb-2.5 pt-3.5 backdrop-blur-md min-[360px]:px-4 min-[360px]:pt-4 md:px-6">
        <div key={activeApp} className="yuno-fade-in flex items-center gap-2">
          {isMusicMode ? (
            <>
              <svg
                viewBox="0 0 24 24"
                className="h-7 w-7 shrink-0"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="11" fill="#FF0033" />
                <circle
                  cx="12"
                  cy="12"
                  r="6.8"
                  fill="none"
                  stroke="#FFFFFF"
                  strokeWidth="1.2"
                />
                <polygon points="10,8.8 16,12 10,15.2" fill="#FFFFFF" />
              </svg>
              <span className="text-lg font-semibold tracking-tight text-white">
                YT Music
              </span>
            </>
          ) : isYoutubeMode ? (
            <>
              <svg
                viewBox="0 0 24 24"
                className="h-6 w-7 shrink-0"
                aria-hidden="true"
              >
                <path
                  fill="#FF0033"
                  d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814z"
                />
                <polygon points="9.545 15.568 15.818 12 9.545 8.432" fill="#FFFFFF" />
              </svg>
              <span className="text-lg font-semibold tracking-tight text-white">
                YouTube
              </span>
            </>
          ) : (
            <>
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#FF0033] text-white">
                <Tv className="h-4 w-4" />
              </div>
              <span className="text-lg font-semibold tracking-tight text-white">
                {activeApp === 'games'
                  ? 'Arcade'
                  : activeApp === 'ytmusic'
                    ? 'YT Music'
                    : activeApp === 'web'
                      ? 'Web TV'
                      : 'YUNO TV'}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 min-[360px]:gap-2">
          {isYoutubeMode && tab === 'home' && (
            <button
              type="button"
              onClick={() => setSearchOpen((prev) => !prev)}
              className={`yuno-press flex h-8 w-8 items-center justify-center rounded-full border transition ${
                searchOpen
                  ? 'border-[#FF0033]/50 bg-[#FF0033]/15 text-[#FF0033]'
                  : 'border-white/10 bg-[#141418] text-zinc-300 hover:border-white/20 hover:text-white'
              }`}
              aria-label={searchOpen ? 'Close search' : 'Search YouTube'}
              title={searchOpen ? 'Close search' : 'Search YouTube'}
            >
              <Search className="h-3.5 w-3.5" />
            </button>
          )}
          {isYoutubeMode && (
            <button
              type="button"
              onClick={() => {
                setNowPlayingOpen(false);
                setSearchOpen(false);
                yuno.sendCommand('cmd.open_app', { appId: 'home' });
              }}
              className="yuno-press flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-[#141418] text-zinc-300 hover:border-white/20 hover:text-white"
              aria-label="Back to Home OS"
              title="Back to Home OS"
            >
              <Home className="h-3.5 w-3.5 text-[#FF0033]" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setStatusOpen(true)}
            className={`yuno-press flex h-8 w-8 items-center justify-center rounded-full border bg-[#141418] hover:border-white/20 ${statusTone}`}
            aria-label={statusLabel}
            title={statusLabel}
          >
            <Tv className="h-3.5 w-3.5 shrink-0" />
          </button>
        </div>
      </header>
      )}

      {/* Transient Toast */}
      {toastPresence.mounted && activeToast && (
        <div className="pointer-events-none fixed inset-x-0 top-16 z-50 flex justify-center px-3 min-[360px]:px-4">
          <div
            data-open={toastPresence.visible}
            className={`yuno-pop w-fit max-w-full rounded-2xl border px-4 py-2.5 text-center text-xs font-medium shadow-2xl break-words sm:max-w-sm ${
              activeToast.level === 'error'
                ? 'border-[#FF0033]/35 bg-[#1D1215] text-red-200'
                : activeToast.level === 'warn'
                  ? 'border-amber-500/30 bg-[#1C1810] text-amber-200'
                  : 'border-white/10 bg-[#141418] text-zinc-200'
            }`}
          >
            {activeToast.message}
          </div>
        </div>
      )}

      {/* Adaptive Body: Full-screen Gamepad OR TV OS Remote OR YouTube UI */}
      {isGameMode ? (
        <AdaptiveGamepad
          profile={gamepadProfile}
          gameId={resolvedGameId}
          onChangeProfile={(profile) =>
            yuno.sendCommand('cmd.set_gamepad_profile', { profile })
          }
          onGameInput={(input) => yuno.sendCommand('cmd.game_input', input)}
          onDpad={(key) => yuno.sendCommand('cmd.dpad', { key })}
          onExitHome={() => {
            setActiveGameId(null);
            yuno.sendCommand('cmd.open_app', { appId: 'home' });
          }}
        />
      ) : !isYoutubeMode ? (
        <div key="remote-ui" className="yuno-view-enter flex min-h-0 flex-1 flex-col">
          <TvRemoteView
            activeApp={activeApp}
            session={yuno.session}
            recentTracks={yuno.library.history.slice(0, 4)}
            onOpenApp={(appId, url) => {
              setActiveGameId(
                appId === 'games' ? (url || 'snake') : null,
              );
              yuno.sendCommand('cmd.open_app', { appId, ...(url ? { url } : {}) });
            }}
            onLaunchWebGame={(url, profile) => {
              setActiveGameId(inferWebGameFromUrl(url)?.id ?? null);
              yuno.sendCommand('cmd.set_gamepad_profile', { profile });
              yuno.sendCommand('cmd.open_app', { appId: 'web', url });
            }}
            onPlayTrack={(track) => yuno.sendCommand('cmd.play_now', { track })}
            onDpad={(key) => yuno.sendCommand('cmd.dpad', { key })}
            onPlay={() => yuno.sendCommand('cmd.play', {})}
            onPause={() => yuno.sendCommand('cmd.pause', {})}
            onSetVolume={(volume) => yuno.sendCommand('cmd.set_volume', { volume })}
            onSetMute={(muted) => yuno.sendCommand('cmd.set_mute', { muted })}
          />
        </div>
      ) : (
        <>
          {/* Main Scrollable Content */}
          <main
            key={tab}
            className={`flex-1 overflow-y-auto ${
              tabDir === 'right'
                ? 'yuno-tab-right'
                : tabDir === 'left'
                  ? 'yuno-tab-left'
                  : 'yuno-fade-in'
            }`}
          >
            {tab === 'home' ? (
              <DiscoverView
                key={activeApp}
                searchEnabled={yuno.searchEnabled}
                searchOpen={searchOpen}
                onCloseSearch={() => setSearchOpen(false)}
                currentVideoId={currentVideoId}
                library={yuno.library}
                localMedia={yuno.localMedia}
                isFavorite={yuno.isFavorite}
                onPlayNow={(track) => yuno.sendCommand('cmd.play_now', { track })}
                onAddToQueue={(track) => {
                  yuno.sendCommand('cmd.queue_add', { track, position: 'end' });
                  yuno.showToast({ level: 'info', message: 'Added to queue' });
                }}
                onToggleFavorite={(track) => void yuno.toggleFavorite(track)}
                onOpenChannel={(ch) => setActiveChannel(ch)}
                onSearch={yuno.searchVideos}
                onResolveUrl={yuno.resolveUrl}
                onFetchFeed={yuno.fetchFeed}
                liveHomeFeed={yuno.liveHomeFeed}
              />
            ) : (
              <LibraryView
                library={yuno.library}
                localMedia={yuno.localMedia}
                currentVideoId={currentVideoId}
                isFavorite={yuno.isFavorite}
                onPlayNow={(track) => yuno.sendCommand('cmd.play_now', { track })}
                onToggleFavorite={(track) => void yuno.toggleFavorite(track)}
                onOpenChannel={(ch) => setActiveChannel(ch)}
                onUnfollowChannel={(ch) => void yuno.toggleChannel(ch)}
                onClearHistory={() => void yuno.clearHistory()}
                onRefreshLocalMedia={() => void yuno.refreshLocalMedia()}
              />
            )}
          </main>

          {/* Persistent One-Handed Bottom Dock */}
          <div className="mx-auto w-full max-w-lg shrink-0 bg-[#0A0A0C]/95 pb-2 pt-1 backdrop-blur-md">
            {yuno.session && (
              <MiniPlayerBar
                session={yuno.session}
                livePositionSec={yuno.livePositionSec}
                barRef={miniBarRef}
                artRef={miniArtRef}
                hideArtwork={Boolean(morphState)}
                onExpand={handleExpandPlayer}
                onPlay={() => yuno.sendCommand('cmd.play', {})}
                onPause={() => yuno.sendCommand('cmd.pause', {})}
                onNext={() => yuno.sendCommand('cmd.next', {})}
              />
            )}

            <nav className="relative grid grid-cols-2 border-t border-white/5 px-4 pt-2 pb-1">
              <div
                className="pointer-events-none absolute left-4 right-4 top-0 h-[2px]"
                aria-hidden="true"
              >
                <div
                  className="h-full w-1/2 px-10 transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]"
                  style={{ transform: `translateX(${TAB_ORDER[tab] * 100}%)` }}
                >
                  <div className="h-full w-full rounded-full bg-[#FF0033] shadow-[0_0_8px_rgba(255,0,51,0.7)]" />
                </div>
              </div>

              <button
                type="button"
                onClick={() => switchTab('home')}
                className={`yuno-press flex flex-col items-center gap-1 py-1 text-xs font-medium ${
                  tab === 'home' ? 'text-[#FF0033]' : 'text-zinc-400'
                }`}
              >
                <Home
                  className={`h-5 w-5 transition-transform duration-200 ${
                    tab === 'home' ? 'scale-110' : 'scale-100'
                  }`}
                />
                <span>Home</span>
              </button>

              <button
                type="button"
                onClick={() => switchTab('library')}
                className={`yuno-press flex flex-col items-center gap-1 py-1 text-xs font-medium ${
                  tab === 'library' ? 'text-[#FF0033]' : 'text-zinc-400'
                }`}
              >
                <Library
                  className={`h-5 w-5 transition-transform duration-200 ${
                    tab === 'library' ? 'scale-110' : 'scale-100'
                  }`}
                />
                <span>Library</span>
              </button>
            </nav>
          </div>
        </>
      )}

      {/* Expanded Now Playing Sheet */}
      {yuno.session && (
        <NowPlayingSheet
          open={nowPlayingOpen}
          onClose={handleMinimizePlayer}
          session={yuno.session}
          livePositionSec={yuno.livePositionSec}
          artRef={sheetArtRef}
          hideArtwork={Boolean(morphState)}
          isFavorite={
            currentVideoId ? yuno.isFavorite(currentVideoId) : false
          }
          onToggleFavorite={(track) => void yuno.toggleFavorite(track)}
          onOpenChannel={(ch) => setActiveChannel(ch)}
          onPlay={() => yuno.sendCommand('cmd.play', {})}
          onPause={() => yuno.sendCommand('cmd.pause', {})}
          onSeek={(positionSec) =>
            yuno.sendCommand('cmd.seek', { positionSec })
          }
          onNext={() => yuno.sendCommand('cmd.next', {})}
          onPrevious={() => yuno.sendCommand('cmd.previous', {})}
          onSetVolume={(volume) =>
            yuno.sendCommand('cmd.set_volume', { volume })
          }
          onSetMute={(muted) => yuno.sendCommand('cmd.set_mute', { muted })}
          onSetPlaybackRate={(rate) =>
            yuno.sendCommand('cmd.set_playback_rate', { rate })
          }
          onSetCaptions={(enabled) =>
            yuno.sendCommand('cmd.set_captions', { enabled })
          }
          onSetRepeat={(mode) => yuno.sendCommand('cmd.set_repeat', { mode })}
          onSetAutoplay={(enabled) =>
            yuno.sendCommand('cmd.set_autoplay', { enabled })
          }
          onSetAspectMode={(mode) =>
            yuno.sendCommand('cmd.set_aspect_mode', { mode })
          }
          onSetSleepTimer={(mode, minutes) =>
            yuno.sendCommand('cmd.set_sleep_timer', { mode, minutes })
          }
          onSetSponsorBlock={(enabled) =>
            yuno.sendCommand('cmd.set_sponsor_block', { enabled })
          }
          onFetchRelated={yuno.fetchRelated}
          liveRelatedFeed={yuno.liveRelatedFeed}
          onPlayTrack={(track) => yuno.sendCommand('cmd.play_now', { track })}
          onPlayQueueItem={(queueItemId) =>
            yuno.sendCommand('cmd.queue_play_item', { queueItemId })
          }
          onRemoveQueueItem={(queueItemId) =>
            yuno.sendCommand('cmd.queue_remove', { queueItemId })
          }
          onClearQueue={() => yuno.sendCommand('cmd.queue_clear', {})}
          onSeekLive={() => yuno.sendCommand('cmd.seek_live', {})}
          onStop={() => yuno.sendCommand('cmd.stop', {})}
        />
      )}

      {/* Channel Uploads Sheet */}
      <ChannelSheet
        channel={activeChannel}
        currentVideoId={currentVideoId}
        isFollowing={
          activeChannel ? yuno.isFollowing(activeChannel.channelId) : false
        }
        isFavorite={yuno.isFavorite}
        onClose={() => setActiveChannel(null)}
        onFetchVideos={yuno.fetchChannelVideos}
        onToggleFollow={(ch) => void yuno.toggleChannel(ch)}
        onPlayNow={(track) => yuno.sendCommand('cmd.play_now', { track })}
        onToggleFavorite={(track) => void yuno.toggleFavorite(track)}
      />

      {/* Shared-element artwork morph overlay */}
      <PlayerMorphOverlay morph={morphState} />

      {/* Connection Status & Credits Modal */}
      <StatusModal
        open={statusOpen}
        onClose={() => setStatusOpen(false)}
        session={yuno.session}
        wsConnected={yuno.wsConnected}
        onUnpair={yuno.unpair}
      />
    </div>
  );
}

export default App;
