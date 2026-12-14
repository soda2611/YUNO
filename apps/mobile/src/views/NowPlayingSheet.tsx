import { useEffect, useRef, useState, type RefObject, type TouchEvent } from 'react';
import {
  Captions,
  ChevronDown,
  ExternalLink,
  Gauge,
  Heart,
  ListMusic,
  ListVideo,
  Loader2,
  Maximize,
  Minimize,
  Moon,
  Pause,
  Play,
  Repeat1,
  RotateCcw,
  RotateCw,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { SessionState, VideoTrack } from '@yuno/protocol';
import { TrackThumbnail } from '../components/TrackThumbnail';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import { formatDuration } from '../utils/format';

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const SLEEP_MINUTES_OPTIONS = [15, 30, 45, 60];

interface NowPlayingSheetProps {
  open: boolean;
  onClose: () => void;
  session: SessionState;
  livePositionSec: number;
  artRef?: RefObject<HTMLDivElement | null>;
  hideArtwork?: boolean;
  isFavorite: boolean;
  onToggleFavorite: (track: VideoTrack) => void;
  onOpenChannel: (channel: {
    channelId: string;
    title: string;
    thumbnailUrl?: string;
  }) => void;
  onPlay: () => void;
  onPause: () => void;
  onSeek: (sec: number) => void;
  onNext: () => void;
  onPrevious: () => void;
  onSetVolume: (vol: number) => void;
  onSetMute: (muted: boolean) => void;
  onSetPlaybackRate: (rate: number) => void;
  onSetCaptions: (enabled: boolean) => void;
  onSetRepeat: (mode: 'off' | 'one') => void;
  onSetAutoplay: (enabled: boolean) => void;
  onSetAspectMode: (mode: 'contain' | 'cover') => void;
  onSetSleepTimer: (mode: 'off' | 'duration' | 'end_of_video', minutes?: number) => void;
  onSetSponsorBlock: (enabled: boolean) => void;
  onFetchRelated: (videoId: string) => Promise<{
    tracks: VideoTrack[];
    playlistId?: string;
    playlistTitle?: string;
    playlistTracks: VideoTrack[];
  }>;
  liveRelatedFeed?: {
    videoId: string;
    playlistId?: string;
    playlistTitle?: string;
    playlistTracks: VideoTrack[];
    tracks: VideoTrack[];
  } | null;
  onPlayTrack: (track: VideoTrack) => void;
  onPlayQueueItem?: (queueItemId: string) => void;
  onRemoveQueueItem?: (queueItemId: string) => void;
  onClearQueue?: () => void;
  onSeekLive: () => void;
  onStop: () => void;
}

export function NowPlayingSheet({
  open,
  onClose,
  session,
  livePositionSec,
  artRef,
  hideArtwork = false,
  isFavorite,
  onToggleFavorite,
  onOpenChannel,
  onPlay,
  onPause,
  onSeek,
  onNext,
  onPrevious,
  onSetVolume,
  onSetMute,
  onSetPlaybackRate,
  onSetCaptions,
  onSetRepeat,
  onSetAutoplay,
  onSetAspectMode,
  onSetSleepTimer,
  onSetSponsorBlock,
  onFetchRelated,
  liveRelatedFeed,
  onPlayTrack,
  onPlayQueueItem,
  onRemoveQueueItem,
  onClearQueue,
  onSeekLive,
  onStop,
}: NowPlayingSheetProps) {
  const [scrubbingVal, setScrubbingVal] = useState<number | null>(null);
  const [volumeDrag, setVolumeDrag] = useState<number | null>(null);
  const [speedOpen, setSpeedOpen] = useState(false);
  const [sleepOpen, setSleepOpen] = useState(false);
  const [sleepTickMs, setSleepTickMs] = useState(() => Date.now());
  const [dragY, setDragY] = useState(0);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const lastVolumeSentAtRef = useRef<number>(0);
  const [related, setRelated] = useState<VideoTrack[]>([]);
  const [playlistTitle, setPlaylistTitle] = useState<string | undefined>(undefined);
  const [playlistTracks, setPlaylistTracks] = useState<VideoTrack[]>([]);
  const [relatedLoading, setRelatedLoading] = useState(false);
  const [listTab, setListTab] = useState<'upnext' | 'mix' | 'queue'>('upnext');

  const liveItem = session.playback.currentItem;
  const liveVideoId = liveItem?.track.videoId ?? null;
  const liveSource = liveItem?.track.source ?? 'youtube';

  useEffect(() => {
    if (!liveVideoId || liveSource === 'local') {
      setRelated([]);
      setPlaylistTitle(undefined);
      setPlaylistTracks([]);
      return;
    }
    let cancelled = false;
    setRelatedLoading(true);
    onFetchRelated(liveVideoId)
      .then((res) => {
        if (!cancelled) {
          setRelated(res.tracks);
          setPlaylistTitle(res.playlistTitle);
          setPlaylistTracks(res.playlistTracks);
        }
      })
      .finally(() => {
        if (!cancelled) setRelatedLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [liveVideoId, liveSource, onFetchRelated]);

  useEffect(() => {
    if (!liveVideoId || !liveRelatedFeed || liveRelatedFeed.videoId !== liveVideoId) {
      return;
    }
    if (liveRelatedFeed.tracks.length > 0 || liveRelatedFeed.playlistTracks.length > 0) {
      setRelated(liveRelatedFeed.tracks);
      setPlaylistTitle(liveRelatedFeed.playlistTitle);
      setPlaylistTracks(liveRelatedFeed.playlistTracks);
      setRelatedLoading(false);
    }
  }, [liveVideoId, liveRelatedFeed]);
  const lastItemRef = useRef(liveItem);
  if (liveItem) lastItemRef.current = liveItem;

  const isActive = open && Boolean(liveItem);
  const { mounted, visible } = useAnimatedPresence(isActive, 320);
  const speedPresence = useAnimatedPresence(speedOpen && !liveItem?.track.isLive, 220);
  const sleepPresence = useAnimatedPresence(sleepOpen, 220);

  const sleepMode = session.playback.sleepTimerMode ?? 'off';
  const sleepEndsAtMs = session.playback.sleepTimerEndsAtMs ?? null;
  useEffect(() => {
    if (!open || sleepMode !== 'duration' || !sleepEndsAtMs) return;
    setSleepTickMs(Date.now());
    const id = window.setInterval(() => setSleepTickMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, [open, sleepMode, sleepEndsAtMs]);

  const currentItem = liveItem ?? lastItemRef.current;
  if (!mounted || !currentItem) return null;

  const { playback } = session;
  const track = currentItem.track;
  const isLive = Boolean(track.isLive);
  const duration = isLive ? 0 : playback.durationSec ?? track.durationSec ?? 0;
  const displayPos = scrubbingVal !== null ? scrubbingVal : livePositionSec;
  const progressPct =
    duration > 0 ? Math.min(100, Math.max(0, (displayPos / duration) * 100)) : 0;
  const displayVol =
    volumeDrag !== null ? volumeDrag : playback.muted ? 0 : playback.volume;

  const isPlaying = playback.status === 'PLAYING';
  const isBusy =
    playback.status === 'LOADING' || playback.status === 'BUFFERING';
  const isAd = playback.status === 'AD_BREAK';

  const scrollToTop = () => {
    sheetRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePlayTrack = (nextTrack: VideoTrack) => {
    scrollToTop();
    onPlayTrack(nextTrack);
  };

  const handlePlayQueueItem = (queueItemId: string) => {
    scrollToTop();
    onPlayQueueItem?.(queueItemId);
  };

  const jumpBy = (deltaSec: number) => {
    if (isAd) return;
    const target = Math.max(
      0,
      duration > 0 ? Math.min(duration, livePositionSec + deltaSec) : livePositionSec + deltaSec,
    );
    onSeek(Math.floor(target));
  };

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    touchStartYRef.current = e.touches[0].clientY;
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    if (touchStartYRef.current === null || e.touches.length !== 1) return;
    const delta = e.touches[0].clientY - touchStartYRef.current;
    if (delta > 0) {
      setDragY(Math.min(delta, 220));
    }
  };

  const handleTouchEnd = () => {
    if (touchStartYRef.current === null) return;
    touchStartYRef.current = null;
    if (dragY > 80) {
      setDragY(0);
      onClose();
    } else {
      setDragY(0);
    }
  };

  return (
    <div
      ref={sheetRef}
      data-open={visible}
      style={
        dragY > 0
          ? {
              transform: `translateY(${dragY}px) scale(${Math.max(0.94, 1 - dragY / 1800)})`,
              transition: 'none',
            }
          : undefined
      }
      className="yuno-player-sheet fixed inset-0 z-40 flex flex-col overflow-y-auto bg-[#0A0A0C] px-3.5 pb-8 pt-3.5 min-[360px]:px-5 min-[360px]:pt-4 md:px-8"
    >
      {/* Top Sheet Header (swipe down to minimize) */}
      <div
        data-open={visible}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className="yuno-player-controls mx-auto flex w-full max-w-5xl items-center justify-between gap-2 touch-none"
      >
        <button
          type="button"
          onClick={onClose}
          className="yuno-press flex h-10 w-10 items-center justify-center rounded-full bg-[#141418] text-zinc-300 hover:text-white"
          aria-label="Minimize player"
        >
          <ChevronDown className="h-5 w-5" />
        </button>

        <div className="text-center">
          <div className="text-[10px] font-semibold uppercase tracking-[0.22em] text-zinc-400">
            Playing on
          </div>
          <div className="text-sm font-medium text-white">
            {session.deviceName}
          </div>
        </div>

        <div className="flex w-10 items-center justify-end">
          {track.source !== 'local' && (
            <a
              href={`https://www.youtube.com/watch?v=${encodeURIComponent(track.videoId)}`}
              target="_blank"
              rel="noreferrer"
              className="yuno-press flex h-10 w-10 items-center justify-center rounded-full bg-[#141418] text-zinc-300 hover:text-white"
              aria-label="Open on YouTube"
              title="Open on YouTube"
            >
              <ExternalLink className="h-4 w-4" />
            </a>
          )}
        </div>
      </div>

      {/* Main Content */}
      <div className="mx-auto flex w-full max-w-md flex-col lg:grid lg:max-w-5xl lg:grid-cols-[minmax(0,1fr)_minmax(340px,420px)] lg:items-start lg:gap-8 lg:py-3">
        <div className="flex min-h-[calc(100dvh-5rem)] flex-col justify-between gap-4 pb-6 pt-3 lg:min-h-0 lg:justify-start lg:gap-5 lg:py-0">
        {/* Artwork with subtle cinema crimson backlight & play/pause scale */}
        <div className="relative">
          <div
            className={`pointer-events-none absolute -inset-4 rounded-3xl blur-2xl transition-opacity duration-500 ${
              isPlaying ? 'yuno-glow-breathe opacity-30' : 'opacity-10'
            }`}
            style={{ background: 'radial-gradient(circle, #FF0033 0%, transparent 70%)' }}
          />
          <div
            ref={artRef}
            className={`relative overflow-hidden rounded-3xl border border-white/10 bg-[#141418] shadow-2xl transition-all duration-300 ease-out ${
              hideArtwork
                ? 'scale-100 opacity-0'
                : isPlaying
                  ? 'scale-100 opacity-100'
                  : 'scale-[0.96] opacity-85'
            }`}
          >
            <TrackThumbnail
              track={track}
              className="aspect-video w-full"
              showDuration={false}
            />
          </div>
        </div>

        {/* Title, Channel & Favorite */}
        <div
          data-open={visible}
          className="yuno-player-controls flex items-start justify-between gap-3"
        >
          <div className="min-w-0 flex-1">
            {isAd && (
              <div className="mb-1.5 inline-flex items-center rounded-full border border-amber-400/35 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                <span>Ad Playing on TV</span>
              </div>
            )}
            <h2 className="line-clamp-2 text-xl font-semibold leading-snug text-white">
              {track.title}
            </h2>
            {track.channelId ? (
              <button
                type="button"
                onClick={() =>
                  onOpenChannel({
                    channelId: track.channelId!,
                    title: track.channelTitle,
                    thumbnailUrl: track.channelThumbnailUrl,
                  })
                }
                className="mt-1 text-left text-sm text-zinc-400 hover:text-white"
              >
                {track.channelTitle}
              </button>
            ) : (
              <p className="mt-1 text-sm text-zinc-400">{track.channelTitle}</p>
            )}
          </div>

          {track.source !== 'local' && (
            <button
              type="button"
              onClick={() => onToggleFavorite(track)}
              className={`yuno-press flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/10 bg-[#141418] ${
                isFavorite ? 'yuno-heart-pop text-[#FF0033]' : 'text-zinc-400 hover:text-white'
              }`}
              aria-label="Favorite"
            >
              <Heart className={`h-5 w-5 ${isFavorite ? 'fill-current' : ''}`} />
            </button>
          )}
        </div>

        {/* Timeline Scrubbing with filled Crimson track (or LIVE badge) */}
        <div>
          {isAd ? (
            <div className="rounded-2xl border border-amber-500/25 bg-amber-500/10 px-4 py-2.5 text-center text-xs font-medium text-amber-300">
              YouTube ad playing on TV — controls resume automatically
            </div>
          ) : isLive ? (
            <div className="flex items-center justify-between rounded-2xl border border-[#FF0033]/35 bg-[#1A1216] px-4 py-2">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 animate-pulse rounded-full bg-[#FF0033]" />
                <span className="text-xs font-semibold uppercase tracking-[0.16em] text-white">
                  Live Stream
                </span>
                <span className="font-mono text-xs text-zinc-400">
                  {formatDuration(livePositionSec)}
                </span>
              </div>
              <button
                type="button"
                onClick={onSeekLive}
                className="rounded-full bg-[#FF0033] px-3 py-1 text-[11px] font-semibold text-white transition hover:bg-[#FF2A4B]"
              >
                Go Live
              </button>
            </div>
          ) : (
            <>
              <div className="relative flex h-5 items-center">
                <div className="pointer-events-none h-1.5 w-full overflow-hidden rounded-full bg-[#1E1E24]">
                  <div
                    className="h-full rounded-full bg-[#FF0033]"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <input
                  type="range"
                  min={0}
                  max={duration > 0 ? duration : 100}
                  step={1}
                  disabled={duration <= 0}
                  value={Math.min(displayPos, duration > 0 ? duration : 100)}
                  onChange={(e) => setScrubbingVal(Number(e.target.value))}
                  onPointerUp={() => {
                    if (scrubbingVal !== null) {
                      onSeek(scrubbingVal);
                      setScrubbingVal(null);
                    }
                  }}
                  onPointerCancel={() => setScrubbingVal(null)}
                  onTouchEnd={() => {
                    if (scrubbingVal !== null) {
                      onSeek(scrubbingVal);
                      setScrubbingVal(null);
                    }
                  }}
                  onTouchCancel={() => setScrubbingVal(null)}
                  className="yuno-slider absolute inset-0 h-5 w-full"
                />
              </div>
              <div className="mt-1 flex justify-between font-mono text-xs text-zinc-400 tabular-nums">
                <span>{formatDuration(displayPos)}</span>
                <span>{formatDuration(duration > 0 ? duration : null)}</span>
              </div>
            </>
          )}
        </div>

        {/* Primary Transport Controls (-10s, Prev, Play/Pause, Next, +10s) */}
        <div className="flex items-center justify-between px-0 min-[360px]:px-2">
          <button
            type="button"
            disabled={isAd}
            onClick={() => jumpBy(-10)}
            className="flex h-9 w-9 flex-col items-center justify-center rounded-full text-zinc-300 transition active:scale-95 hover:bg-white/5 hover:text-white disabled:opacity-30 min-[360px]:h-11 min-[360px]:w-11"
            aria-label="Rewind 10 seconds"
            title="-10s"
          >
            <RotateCcw className="h-4 w-4" />
            <span className="text-[9px] font-semibold">10</span>
          </button>

          <button
            type="button"
            onClick={() => {
              scrollToTop();
              onPrevious();
            }}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-[#141418] p-2.5 text-white transition active:scale-95 hover:bg-[#1E1E24] min-[360px]:h-13 min-[360px]:w-13 min-[360px]:p-3.5"
            aria-label="Previous or restart"
          >
            <SkipBack className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={isPlaying ? onPause : onPlay}
            className="flex h-16 w-16 items-center justify-center rounded-full bg-[#FF0033] text-white shadow-xl shadow-[#FF0033]/30 transition active:scale-95 hover:bg-[#FF2A4B] min-[360px]:h-20 min-[360px]:w-20"
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isBusy ? (
              <Loader2 className="h-7 w-7 animate-spin min-[360px]:h-8 min-[360px]:w-8" />
            ) : isPlaying ? (
              <Pause className="h-7 w-7 fill-current min-[360px]:h-8 min-[360px]:w-8" />
            ) : (
              <Play className="ml-1 h-7 w-7 fill-current min-[360px]:h-8 min-[360px]:w-8" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              scrollToTop();
              if (session.queue.length > 0) {
                onNext();
                return;
              }
              if (playlistTracks.length > 1) {
                const idx = playlistTracks.findIndex((t) => t.videoId === liveVideoId);
                if (idx >= 0 && idx + 1 < playlistTracks.length) {
                  onPlayTrack(playlistTracks[idx + 1]);
                  return;
                }
              }
              if (related.length > 0) {
                onPlayTrack(related[0]);
              } else {
                onNext();
              }
            }}
            className="yuno-press flex h-11 w-11 items-center justify-center rounded-full bg-[#141418] p-2.5 text-white hover:bg-[#1E1E24] min-[360px]:h-13 min-[360px]:w-13 min-[360px]:p-3.5"
            aria-label="Next"
          >
            <SkipForward className="h-5 w-5" />
          </button>

          <button
            type="button"
            disabled={isAd}
            onClick={() => jumpBy(10)}
            className="flex h-9 w-9 flex-col items-center justify-center rounded-full text-zinc-300 transition active:scale-95 hover:bg-white/5 hover:text-white disabled:opacity-30 min-[360px]:h-11 min-[360px]:w-11"
            aria-label="Forward 10 seconds"
            title="+10s"
          >
            <RotateCw className="h-4 w-4" />
            <span className="text-[9px] font-semibold">10</span>
          </button>
        </div>

        {/* Volume Bar */}
        <div className="flex items-center gap-3 rounded-2xl border border-white/5 bg-[#141418] px-4 py-3">
          <button
            type="button"
            onClick={() => onSetMute(!playback.muted)}
            className="text-zinc-300 hover:text-white"
            aria-label={playback.muted ? 'Unmute' : 'Mute'}
          >
            {playback.muted || playback.volume === 0 ? (
              <VolumeX className="h-5 w-5 text-zinc-500" />
            ) : (
              <Volume2 className="h-5 w-5 text-[#FF0033]" />
            )}
          </button>

          <div className="relative flex h-5 flex-1 items-center">
            <div className="pointer-events-none h-1.5 w-full overflow-hidden rounded-full bg-[#1E1E24]">
              <div
                className="h-full rounded-full bg-[#FF0033]"
                style={{ width: `${displayVol}%` }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={displayVol}
              onChange={(e) => {
                const nextVol = Number(e.target.value);
                setVolumeDrag(nextVol);
                const now = Date.now();
                if (now - lastVolumeSentAtRef.current >= 120) {
                  lastVolumeSentAtRef.current = now;
                  onSetVolume(nextVol);
                }
              }}
              onPointerUp={() => {
                if (volumeDrag !== null) {
                  onSetVolume(volumeDrag);
                  setVolumeDrag(null);
                }
              }}
              onPointerCancel={() => setVolumeDrag(null)}
              onTouchEnd={() => {
                if (volumeDrag !== null) {
                  onSetVolume(volumeDrag);
                  setVolumeDrag(null);
                }
              }}
              onTouchCancel={() => setVolumeDrag(null)}
              className="yuno-slider absolute inset-0 h-5 w-full"
              aria-label="TV Volume"
            />
          </div>

          <span className="w-9 text-right font-mono text-xs text-zinc-300 tabular-nums">
            {displayVol}%
          </span>
        </div>

        {/* YouTube Player Functions: Speed · Subtitles (CC) · Loop · Aspect Fit/Fill */}
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-4 gap-1.5 min-[360px]:gap-2">
            <button
              type="button"
              disabled={isLive}
              onClick={() => setSpeedOpen((prev) => !prev)}
              className={`flex items-center justify-center gap-1.5 rounded-2xl border py-2.5 text-xs font-medium transition disabled:opacity-35 ${
                playback.playbackRate !== 1 || speedOpen
                  ? 'border-[#FF0033]/45 bg-[#1A1216] text-white'
                  : 'border-white/5 bg-[#141418] text-zinc-300 hover:text-white'
              }`}
            >
              <Gauge className="h-3.5 w-3.5 text-[#FF0033]" />
              <span>{playback.playbackRate}×</span>
            </button>

            <button
              type="button"
              disabled={track.source === 'local'}
              onClick={() => onSetCaptions(!playback.captionsEnabled)}
              className={`flex items-center justify-center gap-1.5 rounded-2xl border py-2.5 text-xs font-medium transition disabled:opacity-35 ${
                playback.captionsEnabled
                  ? 'border-[#FF0033]/45 bg-[#FF0033] text-white'
                  : 'border-white/5 bg-[#141418] text-zinc-300 hover:text-white'
              }`}
            >
              <Captions className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">CC</span>
            </button>

            <button
              type="button"
              disabled={isLive}
              onClick={() =>
                onSetRepeat(playback.repeatMode === 'one' ? 'off' : 'one')
              }
              className={`flex items-center justify-center gap-1.5 rounded-2xl border py-2.5 text-xs font-medium transition disabled:opacity-35 ${
                playback.repeatMode === 'one'
                  ? 'border-[#FF0033]/45 bg-[#FF0033] text-white'
                  : 'border-white/5 bg-[#141418] text-zinc-300 hover:text-white'
              }`}
            >
              <Repeat1 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Loop</span>
            </button>

            <button
              type="button"
              onClick={() =>
                onSetAspectMode(
                  playback.aspectMode === 'cover' ? 'contain' : 'cover',
                )
              }
              className={`flex items-center justify-center gap-1.5 rounded-2xl border py-2.5 text-xs font-medium transition ${
                playback.aspectMode === 'cover'
                  ? 'border-[#FF0033]/45 bg-[#FF0033] text-white'
                  : 'border-white/5 bg-[#141418] text-zinc-300 hover:text-white'
              }`}
            >
              {playback.aspectMode === 'cover' ? (
                <Minimize className="h-3.5 w-3.5" />
              ) : (
                <Maximize className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">
                {playback.aspectMode === 'cover' ? 'Fill' : 'Fit'}
              </span>
            </button>
          </div>

          {speedPresence.mounted && !isLive && (
            <div
              data-open={speedPresence.visible}
              className="yuno-pop flex items-center justify-between gap-1.5 rounded-2xl border border-white/10 bg-[#141418] p-1.5"
            >
              {SPEED_OPTIONS.map((rate) => (
                <button
                  key={rate}
                  type="button"
                  onClick={() => {
                    onSetPlaybackRate(rate);
                    setSpeedOpen(false);
                  }}
                  className={`flex-1 rounded-xl py-1.5 font-mono text-xs font-medium transition ${
                    playback.playbackRate === rate
                      ? 'bg-[#FF0033] text-white'
                      : 'text-zinc-300 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  {rate}×
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Autoplay + Stop TV Bar */}
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/5 bg-[#141418] px-4 py-2.5">
          <button
            type="button"
            onClick={() => onSetAutoplay(!(playback.autoplayEnabled !== false))}
            className="yuno-press flex flex-1 items-center justify-between gap-3 text-left"
          >
            <div>
              <div className="text-xs font-semibold text-white">
                Autoplay Next
              </div>
              <div className="text-[11px] text-zinc-400">
                {playback.repeatMode === 'one'
                  ? 'Looping current video'
                  : playback.autoplayEnabled !== false
                    ? 'Plays suggested video automatically'
                    : 'Pauses at the end of video'}
              </div>
            </div>
            <span
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 ${
                playback.autoplayEnabled !== false && playback.repeatMode !== 'one'
                  ? 'bg-[#FF0033]'
                  : 'bg-[#27272F]'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform duration-200 ${
                  playback.autoplayEnabled !== false && playback.repeatMode !== 'one'
                    ? 'translate-x-6'
                    : 'translate-x-1'
                }`}
              />
            </span>
          </button>

          <div className="h-6 w-px bg-white/10" />

          <button
            type="button"
            onClick={() => {
              onStop();
              onClose();
            }}
            className="yuno-press flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#1E1E24] text-xs font-medium text-zinc-300 hover:text-[#FF2A4B] sm:h-auto sm:w-auto sm:gap-1.5 sm:px-3 sm:py-1.5"
            aria-label="Stop"
            title="Stop"
          >
            <Square className="h-3 w-3 fill-current" />
            <span className="hidden sm:inline">Stop</span>
          </button>
        </div>

        {/* Sleep Timer & SponsorBlock Quick Controls */}
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setSleepOpen((v) => !v)}
              className={`yuno-press flex items-center justify-center gap-1.5 rounded-2xl border py-2.5 text-xs font-medium transition ${
                sleepMode !== 'off' || sleepOpen
                  ? 'border-[#FF0033]/45 bg-[#1A1216] text-white'
                  : 'border-white/5 bg-[#141418] text-zinc-300 hover:text-white'
              }`}
            >
              <Moon className="h-3.5 w-3.5 text-[#FF0033]" />
              <span>
                {sleepMode === 'end_of_video'
                  ? 'End'
                  : sleepMode === 'duration' && sleepEndsAtMs
                    ? `${Math.max(1, Math.ceil((sleepEndsAtMs - sleepTickMs) / 60_000))}m`
                    : 'Sleep'}
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                onSetSponsorBlock(!(playback.sponsorBlockEnabled !== false))
              }
              className={`yuno-press flex items-center justify-center gap-1.5 rounded-2xl border py-2.5 text-xs font-medium transition ${
                playback.sponsorBlockEnabled !== false
                  ? 'border-[#FF0033]/45 bg-[#1A1216] text-white'
                  : 'border-white/5 bg-[#141418] text-zinc-400 hover:text-white'
              }`}
            >
              <ShieldCheck
                className={`h-3.5 w-3.5 ${
                  playback.sponsorBlockEnabled !== false
                    ? 'text-[#FF0033]'
                    : 'text-zinc-500'
                }`}
              />
              <span>
                {playback.sponsorBlockEnabled !== false
                  ? 'Sponsors'
                  : 'Sponsors Off'}
              </span>
            </button>
          </div>

          {sleepPresence.mounted && (
            <div
              data-open={sleepPresence.visible}
              className="yuno-pop flex flex-wrap items-center gap-1.5 rounded-2xl border border-white/10 bg-[#141418] p-1.5"
            >
              <button
                type="button"
                onClick={() => {
                  onSetSleepTimer('off');
                  setSleepOpen(false);
                }}
                className={`rounded-xl px-2.5 py-1.5 text-xs font-medium transition ${
                  sleepMode === 'off'
                    ? 'bg-[#FF0033] text-white'
                    : 'text-zinc-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                Off
              </button>
              {SLEEP_MINUTES_OPTIONS.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => {
                    onSetSleepTimer('duration', mins);
                    setSleepOpen(false);
                  }}
                  className="flex-1 rounded-xl py-1.5 font-mono text-xs font-medium text-zinc-300 transition hover:bg-white/5 hover:text-white"
                >
                  {mins}m
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  onSetSleepTimer('end_of_video');
                  setSleepOpen(false);
                }}
                className={`rounded-xl px-2.5 py-1.5 text-xs font-medium transition ${
                  sleepMode === 'end_of_video'
                    ? 'bg-[#FF0033] text-white'
                    : 'text-zinc-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                End of video
              </button>
            </div>
          )}
        </div>
        </div>

        {/* Live YouTube Mix / Playlist, Up Next & Queue */}
        {track.source !== 'local' && (
          <div className="mt-4 flex flex-col gap-3 border-t border-white/5 pt-5 lg:mt-0 lg:border-t-0 lg:pt-0">
            <div className="flex items-center gap-1.5 rounded-2xl border border-white/10 bg-[#141418] p-1">
              <button
                type="button"
                onClick={() => setListTab('upnext')}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-medium transition ${
                  listTab === 'upnext'
                    ? 'bg-[#FF0033] text-white'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <span>Up Next</span>
                {related.length > 0 && (
                  <span className="text-[10px] opacity-80">({related.length})</span>
                )}
              </button>

              {playlistTracks.length > 0 && (
                <button
                  type="button"
                  onClick={() => setListTab('mix')}
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-medium transition ${
                    listTab === 'mix'
                      ? 'bg-[#FF0033] text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <ListMusic className="h-3.5 w-3.5" />
                  <span>Mix</span>
                  <span className="text-[10px] opacity-80">({playlistTracks.length})</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setListTab('queue')}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-medium transition ${
                  listTab === 'queue'
                    ? 'bg-[#FF0033] text-white'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <ListVideo className="h-3.5 w-3.5" />
                <span>Queue</span>
                {session.queue.length > 0 && (
                  <span className="text-[10px] opacity-80">({session.queue.length})</span>
                )}
              </button>
            </div>

            {listTab === 'mix' && playlistTracks.length > 0 && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#FF2A4B]">
                    <ListMusic className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      {playlistTitle || 'YouTube Mix / Playlist'}
                    </span>
                  </span>
                </div>

                <div className="flex max-h-96 flex-col gap-1.5 overflow-y-auto rounded-2xl border border-white/10 bg-[#111115] p-2">
                  {playlistTracks.map((pt, idx) => {
                    const isCurrent = pt.videoId === liveVideoId;
                    return (
                      <button
                        key={`pl-${pt.videoId}`}
                        type="button"
                        onClick={() => handlePlayTrack(pt)}
                        className={`yuno-press flex items-center gap-2.5 rounded-xl p-1.5 text-left ${
                          isCurrent
                            ? 'bg-[#FF0033]/15 ring-1 ring-[#FF0033]/40'
                            : 'hover:bg-white/5'
                        }`}
                      >
                        <span className="w-4 shrink-0 text-center font-mono text-[10px] text-zinc-500">
                          {isCurrent ? '▶' : idx + 1}
                        </span>
                        <TrackThumbnail
                          track={pt}
                          isActive={isCurrent}
                          className="h-11 w-20 shrink-0 rounded-lg"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="line-clamp-1 text-xs font-medium text-white">
                            {pt.title}
                          </div>
                          <div className="truncate text-[11px] text-zinc-400">
                            {pt.channelTitle}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {listTab === 'queue' && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
                    Up Next Queue ({session.queue.length})
                  </span>
                  {session.queue.length > 0 && onClearQueue && (
                    <button
                      type="button"
                      onClick={onClearQueue}
                      className="yuno-press flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-zinc-400 hover:bg-white/5 hover:text-[#FF2A4B]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Clear</span>
                    </button>
                  )}
                </div>

                {session.queue.length === 0 ? (
                  <div className="rounded-2xl border border-white/5 bg-[#141418] px-4 py-6 text-center text-xs text-zinc-500">
                    Queue is empty. Tap + on any video in Home or Search to queue it.
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    {session.queue.map((item, idx) => (
                      <div
                        key={item.queueItemId}
                        className="flex items-center gap-2 rounded-2xl border border-white/5 bg-[#141418] p-2"
                      >
                        <span className="w-4 shrink-0 text-center font-mono text-[11px] text-zinc-500">
                          {idx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onPlayQueueItem
                              ? handlePlayQueueItem(item.queueItemId)
                              : handlePlayTrack(item.track)
                          }
                          className="yuno-press flex min-w-0 flex-1 items-center gap-2.5 text-left"
                        >
                          <TrackThumbnail
                            track={item.track}
                            className="h-12 w-20 shrink-0 rounded-xl"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="line-clamp-2 text-xs font-medium text-white">
                              {item.track.title}
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-zinc-400">
                              {item.track.channelTitle}
                            </div>
                          </div>
                        </button>
                        {onRemoveQueueItem && (
                          <button
                            type="button"
                            onClick={() => onRemoveQueueItem(item.queueItemId)}
                            className="yuno-press flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-zinc-400 hover:bg-[#FF0033]/15 hover:text-[#FF2A4B]"
                            aria-label="Remove from queue"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {(listTab === 'upnext' || (listTab === 'mix' && playlistTracks.length === 0)) && (
            <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
                Up Next &amp; Suggested
              </span>
              {!relatedLoading && related.length > 0 && (
                <span className="text-[11px] text-zinc-500">
                  {related.length} videos
                </span>
              )}
            </div>

            {relatedLoading ? (
              <div className="flex flex-col gap-2">
                {[0, 1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="flex items-center gap-3 rounded-2xl border border-white/5 bg-[#141418] p-2"
                  >
                    <div className="yuno-shimmer h-14 w-24 shrink-0 rounded-xl" />
                    <div className="flex-1 space-y-2">
                      <div className="yuno-shimmer h-3.5 w-4/5 rounded" />
                      <div className="yuno-shimmer h-3 w-2/5 rounded" />
                    </div>
                  </div>
                ))}
              </div>
            ) : related.length === 0 ? (
              <div className="rounded-2xl border border-white/5 bg-[#141418] px-4 py-5 text-center text-xs text-zinc-500">
                No suggestions available for this video.
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {related.map((sug, idx) => (
                  <button
                    key={sug.videoId}
                    type="button"
                    onClick={() => handlePlayTrack(sug)}
                    style={{ animationDelay: `${Math.min(idx, 10) * 28}ms` }}
                    className={`yuno-stagger yuno-press flex items-center gap-3 rounded-2xl border p-2 text-left ${
                      idx === 0 && playback.autoplayEnabled !== false
                        ? 'border-[#FF0033]/35 bg-[#191216]'
                        : 'border-white/5 bg-[#141418] hover:border-white/10'
                    }`}
                  >
                    <TrackThumbnail
                      track={sug}
                      className="h-14 w-24 shrink-0 rounded-xl"
                    />
                      <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1">
                        {idx === 0 && (
                          <span className="mb-0.5 inline-block rounded bg-[#FF0033]/20 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-[#FF2A4B]">
                            {playback.autoplayEnabled !== false ? 'Autoplay Next' : 'Top Suggestion'}
                          </span>
                        )}
                        {sug.playlistId && (
                          <span className="mb-0.5 inline-flex items-center gap-0.5 rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-zinc-200">
                            <ListMusic className="h-2.5 w-2.5 text-[#FF2A4B]" />
                            Mix
                          </span>
                        )}
                      </div>
                      <div className="line-clamp-2 text-sm font-medium leading-snug text-white">
                        {sug.title}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-zinc-400">
                        {sug.channelTitle}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
            </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
