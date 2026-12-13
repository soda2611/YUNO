import { useRef, type RefObject } from 'react';
import { Loader2, Pause, Play, SkipForward } from 'lucide-react';
import type { SessionState } from '@yuno/protocol';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import { TrackThumbnail } from './TrackThumbnail';

interface MiniPlayerBarProps {
  session: SessionState;
  livePositionSec: number;
  barRef?: RefObject<HTMLDivElement | null>;
  artRef?: RefObject<HTMLDivElement | null>;
  hideArtwork?: boolean;
  onExpand: () => void;
  onPlay: () => void;
  onPause: () => void;
  onNext: () => void;
}

export function MiniPlayerBar({
  session,
  livePositionSec,
  barRef,
  artRef,
  hideArtwork = false,
  onExpand,
  onPlay,
  onPause,
  onNext,
}: MiniPlayerBarProps) {
  const { playback } = session;
  const liveItem = playback.currentItem;
  const lastItemRef = useRef(liveItem);
  if (liveItem) lastItemRef.current = liveItem;

  const { mounted, visible } = useAnimatedPresence(Boolean(liveItem), 220);
  const item = liveItem ?? lastItemRef.current;
  if (!mounted || !item) return null;

  const isLive = Boolean(item.track.isLive);
  const duration = isLive ? null : playback.durationSec ?? item.track.durationSec ?? null;
  const pct = isLive
    ? 100
    : duration && duration > 0
      ? Math.min(100, Math.max(0, (livePositionSec / duration) * 100))
      : 0;

  const isPlaying = playback.status === 'PLAYING';
  const isBusy =
    playback.status === 'LOADING' || playback.status === 'BUFFERING';

  return (
    <div
      ref={barRef}
      data-open={visible}
      className="yuno-pop mx-3 mb-2 overflow-hidden rounded-2xl border border-white/10 bg-[#141418] shadow-2xl"
    >
      <div className="flex items-center gap-3 p-2">
        <button
          type="button"
          onClick={onExpand}
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
        >
          <div
            ref={artRef}
            className={`shrink-0 transition-opacity duration-75 ${
              hideArtwork ? 'opacity-0' : 'opacity-100'
            }`}
          >
            <TrackThumbnail
              track={item.track}
              className="h-11 w-[72px] rounded-xl"
              showDuration={false}
            />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium text-white">
              {item.track.title}
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-zinc-400">
              {isLive ? (
                <span className="shrink-0 rounded bg-[#FF0033] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-white">
                  LIVE
                </span>
              ) : isPlaying ? (
                <span className="yuno-eq shrink-0" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </span>
              ) : null}
              <span className="truncate">
                {playback.status === 'AD_BREAK'
                  ? 'Ad playing on TV'
                  : playback.status === 'ERROR'
                    ? 'Playback issue on TV'
                    : item.track.channelTitle}
              </span>
            </div>
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={isPlaying ? onPause : onPlay}
            className="yuno-press flex h-10 w-10 items-center justify-center rounded-full bg-[#FF0033] text-white shadow-md shadow-[#FF0033]/25 hover:bg-[#FF2A4B]"
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : isPlaying ? (
              <Pause className="h-4 w-4 fill-current" />
            ) : (
              <Play className="ml-0.5 h-4 w-4 fill-current" />
            )}
          </button>

          <button
            type="button"
            onClick={onNext}
            className="flex h-10 w-10 items-center justify-center rounded-full text-zinc-300 transition hover:bg-white/5 hover:text-white"
            aria-label="Next"
          >
            <SkipForward className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Live YouTube-style Crimson Progress Hairline */}
      <div className="h-[2.5px] w-full bg-white/10">
        <div
          className="h-full bg-[#FF0033] transition-all duration-200"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
