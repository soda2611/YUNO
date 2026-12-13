import {
  AlertCircle,
  Loader2,
  Pause,
  Play,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { OverlayPayload, SessionState } from '@yuno/protocol';

interface OverlayHudProps {
  session: SessionState;
  overlay: OverlayPayload | null;
  visible: boolean;
}

function formatTime(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return '--:--';
  const total = Math.max(0, Math.floor(sec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function OverlayHud({ session, overlay, visible }: OverlayHudProps) {
  const { playback, queue } = session;
  const track = playback.currentItem?.track;
  const isLive = Boolean(track?.isLive);
  const duration = isLive ? null : playback.durationSec ?? track?.durationSec ?? null;
  const progressPct = isLive
    ? 100
    : duration && duration > 0
      ? Math.min(100, Math.max(0, (playback.positionSec / duration) * 100))
      : 0;

  const isVolumeOnly = overlay?.reason === 'volume';
  const nextTrack = queue[0]?.track;

  return (
    <div
      className={`pointer-events-none absolute inset-0 z-20 flex flex-col justify-end transition-all duration-300 ease-out ${
        visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-3'
      }`}
    >
      {/* Top-right compact volume pill */}
      <div
        className={`absolute right-12 top-10 flex items-center gap-3.5 rounded-2xl border border-white/10 bg-[#141418]/95 px-5 py-3 shadow-2xl transition-all duration-200 ease-out ${
          visible && isVolumeOnly
            ? 'opacity-100 translate-y-0 scale-100'
            : 'opacity-0 -translate-y-2 scale-95'
        }`}
      >
          {playback.muted || playback.volume === 0 ? (
            <VolumeX className="h-6 w-6 text-zinc-400" />
          ) : (
            <Volume2 className="h-6 w-6 text-[#FF0033]" />
          )}
          <div className="h-2 w-36 overflow-hidden rounded-full bg-white/15">
            <div
              className="h-full rounded-full bg-[#FF0033] transition-all duration-150"
              style={{ width: `${playback.muted ? 0 : playback.volume}%` }}
            />
          </div>
          <span className="w-11 text-right font-mono text-lg font-medium text-white tabular-nums">
            {playback.muted ? '0%' : `${playback.volume}%`}
          </span>
        </div>

      {/* Bottom contextual gradient bar */}
      <div className="bg-gradient-to-t from-black/95 via-black/65 to-transparent px-12 pb-10 pt-28 lg:px-16">
        {overlay?.message && (
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/10 bg-[#141418]/95 px-4 py-1.5 text-sm font-medium text-zinc-200">
            {playback.status === 'ERROR' && (
              <AlertCircle className="h-4 w-4 text-[#FF2A4B]" />
            )}
            <span>{overlay.message}</span>
          </div>
        )}

        {track && (
          <div className="flex flex-col gap-4">
            <div className="flex items-end justify-between gap-8">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2.5 text-sm font-semibold uppercase tracking-[0.18em] text-[#FF2A4B]">
                  {playback.status === 'PAUSED' && (
                    <>
                      <Pause className="h-4 w-4" />
                      <span>Paused</span>
                    </>
                  )}
                  {(playback.status === 'LOADING' ||
                    playback.status === 'BUFFERING') && (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Loading</span>
                    </>
                  )}
                  {playback.status === 'PLAYING' && (
                    <>
                      <Play className="h-4 w-4 fill-current" />
                      <span>{isLive ? '● LIVE' : 'Now Playing'}</span>
                    </>
                  )}
                  {playback.status === 'ERROR' && (
                    <span className="text-[#FF2A4B]">Playback Issue</span>
                  )}
                  {playback.status === 'AD_BREAK' && (
                    <span className="text-amber-400">Ad Playing</span>
                  )}
                </div>

                <h2 className="mt-1.5 truncate text-3xl font-semibold tracking-tight text-white lg:text-4xl">
                  {track.title}
                </h2>
                <p className="mt-1 truncate text-lg text-zinc-300">
                  {track.channelTitle}
                </p>
              </div>

              {nextTrack && (
                <div className="hidden max-w-sm shrink-0 rounded-2xl border border-white/10 bg-[#141418]/90 px-4 py-3 lg:block">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
                    Up Next
                  </div>
                  <div className="mt-0.5 truncate text-sm font-medium text-white">
                    {nextTrack.title}
                  </div>
                </div>
              )}
            </div>

            {/* Progress bar with white playhead dot */}
            <div className="flex items-center gap-4">
              <span className="w-16 font-mono text-base text-zinc-200 tabular-nums">
                {formatTime(playback.positionSec)}
              </span>
              <div className="relative h-1.5 flex-1 rounded-full bg-white/20">
                <div
                  className="relative h-full rounded-full bg-[#FF0033] transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                >
                  <span className="absolute -right-1.5 top-1/2 h-3 w-3 -translate-y-1/2 rounded-full bg-white shadow" />
                </div>
              </div>
              <span className="w-16 text-right font-mono text-base text-zinc-400 tabular-nums">
                {isLive ? 'LIVE' : formatTime(duration)}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
