import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Heart,
  Loader2,
  Plus,
  X,
} from 'lucide-react';
import type { VideoTrack } from '@yuno/protocol';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import { ChannelAvatar } from './ChannelAvatar';
import { TrackThumbnail } from './TrackThumbnail';

interface ChannelSheetProps {
  channel: { channelId: string; title: string; thumbnailUrl?: string } | null;
  currentVideoId: string | null;
  isFollowing: boolean;
  isFavorite: (videoId: string) => boolean;
  onClose: () => void;
  onFetchVideos: (channelId: string) => Promise<{
    channelTitle?: string;
    videos: VideoTrack[];
    errorMessage?: string;
  }>;
  onToggleFollow: (channel: {
    channelId: string;
    title: string;
    thumbnailUrl?: string;
  }) => void;
  onPlayNow: (track: VideoTrack) => void;
  onToggleFavorite: (track: VideoTrack) => void;
}

export function ChannelSheet({
  channel,
  currentVideoId,
  isFollowing,
  isFavorite,
  onClose,
  onFetchVideos,
  onToggleFollow,
  onPlayNow,
  onToggleFavorite,
}: ChannelSheetProps) {
  const [loading, setLoading] = useState(false);
  const [title, setTitle] = useState('');
  const [videos, setVideos] = useState<VideoTrack[]>([]);
  const [error, setError] = useState<string | null>(null);

  const lastChannelRef = useRef(channel);
  if (channel) lastChannelRef.current = channel;
  const { mounted, visible } = useAnimatedPresence(Boolean(channel), 250);
  const activeChannel = channel ?? lastChannelRef.current;

  useEffect(() => {
    if (!channel) return;
    let cancelled = false;
    setTitle(channel.title);
    setLoading(true);
    setError(null);
    setVideos([]);

    onFetchVideos(channel.channelId)
      .then((res) => {
        if (cancelled) return;
        if (res.channelTitle) setTitle(res.channelTitle);
        if (res.errorMessage) {
          setError(res.errorMessage);
        } else {
          setVideos(res.videos);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [channel, onFetchVideos]);

  if (!mounted || !activeChannel) return null;

  return (
    <div
      data-open={visible}
      className="yuno-backdrop fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        data-open={visible}
        className="yuno-sheet flex max-h-[85vh] w-full max-w-lg flex-col rounded-t-3xl border-t border-white/10 bg-[#0A0A0C]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
          <ChannelAvatar
            title={title || activeChannel.title}
            src={activeChannel.thumbnailUrl}
            className="h-10 w-10"
            textClassName="text-sm font-semibold text-[#FF0033]"
          />
          <div className="min-w-0 flex-1">
            <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-400">
              Channel
            </div>
            <h2 className="truncate text-lg font-semibold text-white">
              {title || activeChannel.title}
            </h2>
          </div>

          <button
            type="button"
            onClick={() =>
              onToggleFollow({
                channelId: activeChannel.channelId,
                title: title || activeChannel.title,
                thumbnailUrl: activeChannel.thumbnailUrl,
              })
            }
            className={`flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium transition ${
              isFollowing
                ? 'border border-white/15 bg-[#1E1E24] text-white'
                : 'bg-[#FF0033] text-white hover:bg-[#FF2A4B]'
            }`}
          >
            {isFollowing ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                <span>Following</span>
              </>
            ) : (
              <>
                <Plus className="h-3.5 w-3.5" />
                <span>Follow</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#141418] text-zinc-300 hover:text-white"
            aria-label="Close channel"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {loading ? (
            <div className="flex flex-col items-center py-12 text-zinc-400">
              <Loader2 className="h-6 w-6 animate-spin text-[#FF0033]" />
              <span className="mt-3 text-xs">Loading channel uploads…</span>
            </div>
          ) : error ? (
            <div className="rounded-2xl border border-[#FF0033]/30 bg-[#FF0033]/10 px-4 py-3 text-sm text-red-200">
              {error}
            </div>
          ) : videos.length === 0 ? (
            <div className="py-12 text-center text-sm text-zinc-400">
              No videos found on this channel.
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {videos.map((track) => {
                const fav = isFavorite(track.videoId);
                return (
                  <div
                    key={track.videoId}
                    className="flex items-center gap-2.5 rounded-2xl border border-white/5 bg-[#141418] p-2"
                  >
                    <button
                      type="button"
                      onClick={() => onPlayNow(track)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <TrackThumbnail
                        track={track}
                        isActive={track.videoId === currentVideoId}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="line-clamp-2 text-sm font-medium text-white">
                          {track.title}
                        </div>
                        <div className="mt-1 truncate text-xs text-zinc-400">
                          {track.channelTitle}
                        </div>
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onToggleFavorite(track)}
                        className={`yuno-press flex h-8 w-8 items-center justify-center rounded-xl bg-[#1E1E24] ${
                          fav
                            ? 'text-[#FF0033]'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                        aria-label="Favorite"
                      >
                        <Heart
                          className={`h-3.5 w-3.5 ${fav ? 'yuno-heart-pop fill-current' : ''}`}
                        />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
