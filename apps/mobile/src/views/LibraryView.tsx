import { useState } from 'react';
import {
  ChevronRight,
  Clock,
  Film,
  Heart,
  RefreshCw,
  Trash2,
  Tv,
} from 'lucide-react';
import type { LibrarySnapshot, VideoTrack } from '@yuno/protocol';
import { TrackThumbnail } from '../components/TrackThumbnail';

type Section = 'history' | 'favorites' | 'channels' | 'local';

interface LibraryViewProps {
  library: LibrarySnapshot;
  localMedia: VideoTrack[];
  mediaDir: string;
  currentVideoId: string | null;
  isFavorite: (videoId: string) => boolean;
  onPlayNow: (track: VideoTrack) => void;
  onToggleFavorite: (track: VideoTrack) => void;
  onOpenChannel: (channel: { channelId: string; title: string }) => void;
  onUnfollowChannel: (channel: { channelId: string; title: string }) => void;
  onClearHistory: () => void;
  onRefreshLocalMedia: () => void;
}

export function LibraryView({
  library,
  localMedia,
  mediaDir,
  currentVideoId,
  isFavorite,
  onPlayNow,
  onToggleFavorite,
  onOpenChannel,
  onUnfollowChannel,
  onClearHistory,
  onRefreshLocalMedia,
}: LibraryViewProps) {
  const [section, setSection] = useState<Section>('history');

  const tabs: Array<{ id: Section; label: string; count: number }> = [
    { id: 'history', label: 'History', count: library.history.length },
    { id: 'favorites', label: 'Favorites', count: library.favorites.length },
    { id: 'channels', label: 'Channels', count: library.channels.length },
    { id: 'local', label: 'Local Files', count: localMedia.length },
  ];

  const renderTracks = (tracks: VideoTrack[], emptyText: string) => {
    if (tracks.length === 0) {
      return (
        <div className="mt-10 flex flex-col items-center px-6 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-[#141418]">
            {section === 'local' ? (
              <Film className="h-6 w-6 text-zinc-400" />
            ) : section === 'favorites' ? (
              <Heart className="h-6 w-6 text-zinc-400" />
            ) : (
              <Clock className="h-6 w-6 text-zinc-400" />
            )}
          </div>
          <p className="mt-4 text-sm font-medium text-white">{emptyText}</p>
          {section === 'local' && (
            <p className="mt-1.5 max-w-xs text-xs text-zinc-400">
              Drop <code className="text-zinc-200">.mp4</code>, <code className="text-zinc-200">.webm</code>, or <code className="text-zinc-200">.mp3</code> files into <code className="text-zinc-200">{mediaDir}</code> on your PC to play with YUNO&apos;s 100% native TV player.
            </p>
          )}
        </div>
      );
    }

    return (
      <div className="flex flex-col gap-2.5">
        {tracks.map((track, idx) => {
          const fav = isFavorite(track.videoId);
          const isActive = track.videoId === currentVideoId;
          return (
            <div
              key={track.videoId}
              style={{ animationDelay: `${Math.min(idx, 10) * 30}ms` }}
              className={`yuno-stagger flex items-center gap-2.5 rounded-2xl border p-2 transition-colors ${
                isActive
                  ? 'border-[#FF0033]/40 bg-[#1A1216]'
                  : 'border-white/5 bg-[#141418] hover:border-white/10'
              }`}
            >
              <button
                type="button"
                onClick={() => onPlayNow(track)}
                className="yuno-press flex min-w-0 flex-1 items-center gap-3 text-left"
              >
                <TrackThumbnail track={track} isActive={isActive} />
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
                {track.source !== 'local' && (
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(track)}
                    className={`yuno-press flex h-8 w-8 items-center justify-center rounded-xl bg-[#1E1E24] ${
                      fav ? 'text-[#FF0033]' : 'text-zinc-400 hover:text-white'
                    }`}
                    aria-label="Favorite"
                  >
                    <Heart className={`h-3.5 w-3.5 ${fav ? 'yuno-heart-pop fill-current' : ''}`} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-4 px-4 pb-6 pt-2">
      {/* Sub-tabs */}
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 no-scrollbar">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSection(t.id)}
            className={`flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
              section === t.id
                ? 'bg-[#FF0033] text-white'
                : 'border border-white/10 bg-[#141418] text-zinc-300 hover:text-white'
            }`}
          >
            <span>{t.label}</span>
            {t.count > 0 && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                  section === t.id ? 'bg-black/25 text-white' : 'bg-[#1E1E24] text-zinc-400'
                }`}
              >
                {t.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Section Actions */}
      {section === 'history' && library.history.length > 0 && (
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
            Watched on TV
          </span>
          <button
            type="button"
            onClick={onClearHistory}
            className="flex items-center gap-1 text-xs font-medium text-zinc-400 hover:text-[#FF2A4B]"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear</span>
          </button>
        </div>
      )}

      {section === 'local' && (
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
            PC Media Folder
          </span>
          <button
            type="button"
            onClick={onRefreshLocalMedia}
            className="flex items-center gap-1.5 text-xs font-medium text-zinc-300 hover:text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Rescan</span>
          </button>
        </div>
      )}

      {/* Section Body */}
      <div key={section} className="yuno-fade-in flex flex-col gap-3">
        {section === 'history' &&
          renderTracks(library.history, 'No watch history yet')}
        {section === 'favorites' &&
          renderTracks(library.favorites, 'No favorite videos saved')}
        {section === 'local' &&
          renderTracks(localMedia, 'No local media files found')}

        {section === 'channels' && (
          library.channels.length === 0 ? (
            <div className="yuno-scale-in mt-10 flex flex-col items-center px-6 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-[#141418]">
                <Tv className="h-6 w-6 text-zinc-400" />
              </div>
              <p className="mt-4 text-sm font-medium text-white">
                No followed channels
              </p>
              <p className="mt-1 max-w-xs text-xs text-zinc-400">
                Tap any channel name in Home or Now Playing to follow it locally without signing in.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {library.channels.map((ch, idx) => (
                <div
                  key={ch.channelId}
                  style={{ animationDelay: `${Math.min(idx, 10) * 30}ms` }}
                  className="yuno-stagger flex items-center justify-between rounded-2xl border border-white/5 bg-[#141418] px-4 py-3 transition-colors hover:border-white/10"
                >
                  <button
                    type="button"
                    onClick={() =>
                      onOpenChannel({ channelId: ch.channelId, title: ch.title })
                    }
                    className="yuno-press flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#1E1E24] text-sm font-semibold text-[#FF0033]">
                    {ch.title.slice(0, 1).toUpperCase()}
                  </div>
                  <span className="truncate text-sm font-medium text-white">
                    {ch.title}
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-zinc-500" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUnfollowChannel({ channelId: ch.channelId, title: ch.title })
                  }
                  className="yuno-press ml-2 rounded-full border border-white/10 bg-[#1E1E24] px-3 py-1 text-xs font-medium text-zinc-300 hover:text-[#FF2A4B]"
                >
                  Unfollow
                </button>
              </div>
            ))}
          </div>
        )
      )}
      </div>
    </div>
  );
}
