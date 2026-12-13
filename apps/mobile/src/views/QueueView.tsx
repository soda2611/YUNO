import {
  ArrowDown,
  ArrowUp,
  ListVideo,
  Play,
  Trash2,
  X,
} from 'lucide-react';
import type { SessionState } from '@yuno/protocol';
import { formatDuration } from '../utils/format';

interface QueueViewProps {
  session: SessionState | null;
  onPlayQueued: (queueItemId: string) => void;
  onRemove: (queueItemId: string) => void;
  onReorder: (queueItemId: string, toIndex: number) => void;
  onClear: () => void;
}

export function QueueView({
  session,
  onPlayQueued,
  onRemove,
  onReorder,
  onClear,
}: QueueViewProps) {
  const current = session?.playback.currentItem;
  const queue = session?.queue ?? [];

  return (
    <div className="flex flex-col gap-5 px-4 pb-6 pt-2">
      {current && (
        <div className="yuno-scale-in">
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
            Playing Now
          </div>
          <div className="flex items-center gap-3 rounded-2xl border border-[#FF0033]/35 bg-[#141418] p-2.5 shadow-lg shadow-[#FF0033]/5">
            <img
              src={current.track.thumbnailUrl}
              alt={current.track.title}
              className="h-14 w-24 shrink-0 rounded-xl object-cover"
            />
            <div className="min-w-0 flex-1">
              <div className="line-clamp-2 text-sm font-medium text-white">
                {current.track.title}
              </div>
              <div className="mt-0.5 truncate text-xs text-zinc-400">
                {current.track.channelTitle}
              </div>
            </div>
          </div>
        </div>
      )}

      <div>
        <div className="mb-2.5 flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
            Up Next ({queue.length})
          </span>
          {queue.length > 0 && (
            <button
              type="button"
              onClick={onClear}
              className="yuno-press flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-zinc-400 hover:bg-white/5 hover:text-[#FF2A4B]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          )}
        </div>

        {queue.length === 0 ? (
          <div className="yuno-scale-in mt-10 flex flex-col items-center px-6 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-[#141418]">
              <ListVideo className="h-6 w-6 text-zinc-400" />
            </div>
            <p className="mt-4 text-sm font-medium text-white">Queue is empty</p>
            <p className="mt-1 text-xs text-zinc-400">
              Tap the queue icon on any video in Discover to line it up next.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {queue.map((item, idx) => (
              <div
                key={item.queueItemId}
                style={{ animationDelay: `${Math.min(idx, 10) * 30}ms` }}
                className="yuno-stagger flex items-center gap-2 rounded-2xl border border-white/5 bg-[#141418] p-2 transition-colors hover:border-white/10"
              >
                <span className="w-5 shrink-0 text-center font-mono text-xs text-zinc-500 tabular-nums">
                  {idx + 1}
                </span>

                <button
                  type="button"
                  onClick={() => onPlayQueued(item.queueItemId)}
                  className="yuno-press flex min-w-0 flex-1 items-center gap-2.5 text-left"
                >
                  <div className="relative h-14 w-24 shrink-0 overflow-hidden rounded-xl bg-black">
                    <img
                      src={item.track.thumbnailUrl}
                      alt={item.track.title}
                      className="h-full w-full object-cover"
                    />
                    <div className="absolute inset-0 flex items-center justify-center bg-black/35 opacity-0 transition hover:opacity-100">
                      <Play className="h-5 w-5 fill-white text-white" />
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="line-clamp-2 text-sm font-medium text-white">
                      {item.track.title}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-400">
                      <span className="truncate">{item.track.channelTitle}</span>
                      {item.track.durationSec !== null && (
                        <span className="shrink-0 font-mono">
                          • {formatDuration(item.track.durationSec)}
                        </span>
                      )}
                    </div>
                  </div>
                </button>

                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => onReorder(item.queueItemId, idx - 1)}
                    className="yuno-press flex h-8 w-7 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/5 hover:text-white disabled:opacity-25"
                    aria-label="Move up"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === queue.length - 1}
                    onClick={() => onReorder(item.queueItemId, idx + 1)}
                    className="yuno-press flex h-8 w-7 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/5 hover:text-white disabled:opacity-25"
                    aria-label="Move down"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemove(item.queueItemId)}
                    className="yuno-press flex h-8 w-7 items-center justify-center rounded-lg text-zinc-400 hover:bg-[#FF0033]/15 hover:text-[#FF2A4B]"
                    aria-label="Remove from queue"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
