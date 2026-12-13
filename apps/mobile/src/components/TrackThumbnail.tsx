import { Film } from 'lucide-react';
import type { VideoTrack } from '@yuno/protocol';
import { formatDuration } from '../utils/format';

interface TrackThumbnailProps {
  track: VideoTrack;
  isActive?: boolean;
  className?: string;
  showDuration?: boolean;
}

export function TrackThumbnail({
  track,
  isActive = false,
  className = 'h-16 w-28 rounded-xl',
  showDuration = true,
}: TrackThumbnailProps) {
  const isLocal = track.source === 'local' || !track.thumbnailUrl;

  return (
    <div className={`relative shrink-0 overflow-hidden bg-[#0A0A0C] ${className}`}>
      {isLocal ? (
        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#1E1E24] to-[#111115]">
          <Film className="h-6 w-6 text-[#FF0033]" />
        </div>
      ) : (
        <img
          src={track.thumbnailUrl}
          alt={track.title}
          loading="lazy"
          className="h-full w-full object-cover"
        />
      )}

      {isActive ? (
        <span className="absolute left-1.5 top-1.5 rounded bg-[#FF0033] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
          On TV
        </span>
      ) : track.source === 'local' ? (
        <span className="absolute left-1.5 top-1.5 rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-zinc-200">
          Local
        </span>
      ) : null}

      {showDuration && track.isLive ? (
        <span className="absolute bottom-1 right-1 rounded bg-[#FF0033] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
          LIVE
        </span>
      ) : showDuration && track.durationSec !== null ? (
        <span className="absolute bottom-1 right-1 rounded bg-black/85 px-1.5 py-0.5 font-mono text-[10px] font-medium text-white">
          {formatDuration(track.durationSec)}
        </span>
      ) : null}
    </div>
  );
}
