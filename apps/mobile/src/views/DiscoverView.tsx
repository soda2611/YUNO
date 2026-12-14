import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  ClipboardPaste,
  Clock,
  Heart,
  Link2,
  ListMusic,
  ListPlus,
  Loader2,
  Play,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import type { LibrarySnapshot, VideoTrack } from '@yuno/protocol';
import { ChannelAvatar } from '../components/ChannelAvatar';
import { TrackThumbnail } from '../components/TrackThumbnail';
import {
  clearSearchHistory,
  loadSearchHistory,
  removeSearchQuery,
  saveSearchQuery,
} from '../store/localStorage';
import { formatDuration, isLikelyYouTubeInput } from '../utils/format';

interface DiscoverViewProps {
  searchEnabled: boolean;
  searchOpen?: boolean;
  onCloseSearch?: () => void;
  currentVideoId: string | null;
  library: LibrarySnapshot;
  localMedia: VideoTrack[];
  isFavorite: (videoId: string) => boolean;
  onPlayNow: (track: VideoTrack) => void;
  onAddToQueue?: (track: VideoTrack) => void;
  onToggleFavorite: (track: VideoTrack) => void;
  onOpenChannel: (channel: {
    channelId: string;
    title: string;
    thumbnailUrl?: string;
  }) => void;
  onSearch: (query: string, page?: number) => Promise<{
    results: VideoTrack[];
    errorCode?: string;
    errorMessage?: string;
  }>;
  onResolveUrl: (input: string) => Promise<{
    track?: VideoTrack;
    errorMessage?: string;
  }>;
  onFetchFeed: (categoryId?: string, page?: number) => Promise<{
    results: VideoTrack[];
    errorCode?: string;
    errorMessage?: string;
  }>;
  liveHomeFeed?: VideoTrack[] | null;
}

const CATEGORIES = [
  { id: '', label: 'Home' },
  { id: 'live', label: 'Live' },
  { id: '10', label: 'Music' },
  { id: '17', label: 'Sports' },
  { id: '25', label: 'News' },
  { id: '28', label: 'Tech' },
];

export function DiscoverView({
  searchEnabled,
  searchOpen = false,
  onCloseSearch,
  currentVideoId,
  library,
  localMedia,
  isFavorite,
  onPlayNow,
  onAddToQueue,
  onToggleFavorite,
  onOpenChannel,
  onSearch,
  onResolveUrl,
  onFetchFeed,
  liveHomeFeed,
}: DiscoverViewProps) {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [feedLoading, setFeedLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [apiKeyMissing, setApiKeyMissing] = useState(!searchEnabled);
  const [categoryId, setCategoryId] = useState('');
  const [feedResults, setFeedResults] = useState<VideoTrack[]>([]);
  const [feedPage, setFeedPage] = useState(0);
  const [feedHasMore, setFeedHasMore] = useState(true);
  const [loadingMoreFeed, setLoadingMoreFeed] = useState(false);

  const [resolvedTrack, setResolvedTrack] = useState<VideoTrack | null>(null);
  const [searchResults, setSearchResults] = useState<VideoTrack[] | null>(null);
  const [activeSearchQuery, setActiveSearchQuery] = useState('');
  const [searchPage, setSearchPage] = useState(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (searchOpen) {
      const id = window.setTimeout(() => searchInputRef.current?.focus(), 60);
      return () => window.clearTimeout(id);
    }
  }, [searchOpen]);
  const [searchHasMore, setSearchHasMore] = useState(true);
  const [loadingMoreSearch, setLoadingMoreSearch] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>(() =>
    loadSearchHistory(),
  );
  const [searchFocused, setSearchFocused] = useState(false);

  const feedSentinelRef = useRef<HTMLDivElement | null>(null);
  const searchSentinelRef = useRef<HTMLDivElement | null>(null);
  const lastAutoResolvedRef = useRef<string>('');

  const supportsClipboardRead =
    typeof navigator !== 'undefined' &&
    typeof navigator.clipboard?.readText === 'function';

  useEffect(() => {
    setApiKeyMissing(!searchEnabled);
  }, [searchEnabled]);

  useEffect(() => {
    let cancelled = false;
    setFeedLoading(true);
    setFeedPage(0);
    setFeedHasMore(true);
    onFetchFeed(categoryId, 0)
      .then((res) => {
        if (cancelled) return;
        if (res.errorMessage) {
          setFeedResults([]);
          setFeedHasMore(false);
        } else {
          setFeedResults(res.results);
          setFeedHasMore(res.results.length > 0);
        }
      })
      .finally(() => {
        if (!cancelled) setFeedLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [categoryId, onFetchFeed]);

  useEffect(() => {
    if (categoryId || !liveHomeFeed || liveHomeFeed.length === 0) return;
    if (feedPage > 0) return;
    setFeedResults(liveHomeFeed.slice(0, 20));
    setFeedHasMore(true);
    setFeedLoading(false);
  }, [categoryId, liveHomeFeed, feedPage]);

  useEffect(() => {
    const el = feedSentinelRef.current;
    if (!el || feedLoading || loadingMoreFeed || !feedHasMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return;
        const nextPage = feedPage + 1;
        setLoadingMoreFeed(true);
        void onFetchFeed(categoryId, nextPage)
          .then((res) => {
            if (res.errorMessage || res.results.length === 0) {
              setFeedHasMore(false);
              return;
            }
            setFeedPage(nextPage);
            setFeedResults((prev) => {
              const seen = new Set(prev.map((t) => t.videoId));
              const fresh = res.results.filter((t) => !seen.has(t.videoId));
              if (fresh.length === 0 && nextPage >= 5) {
                setFeedHasMore(false);
              }
              return [...prev, ...fresh];
            });
          })
          .finally(() => {
            setLoadingMoreFeed(false);
          });
      },
      { rootMargin: '260px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [categoryId, feedPage, feedLoading, loadingMoreFeed, feedHasMore, onFetchFeed]);

  useEffect(() => {
    const el = searchSentinelRef.current;
    if (
      !el ||
      !activeSearchQuery ||
      searchResults === null ||
      loading ||
      loadingMoreSearch ||
      !searchHasMore
    ) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return;
        const nextPage = searchPage + 1;
        setLoadingMoreSearch(true);
        void onSearch(activeSearchQuery, nextPage)
          .then((res) => {
            if (res.errorMessage || res.results.length === 0) {
              setSearchHasMore(false);
              return;
            }
            setSearchPage(nextPage);
            setSearchResults((prev) => {
              const base = prev ?? [];
              const seen = new Set(base.map((t) => t.videoId));
              const fresh = res.results.filter((t) => !seen.has(t.videoId));
              if (fresh.length === 0 && nextPage >= 5) {
                setSearchHasMore(false);
              }
              return [...base, ...fresh];
            });
          })
          .finally(() => {
            setLoadingMoreSearch(false);
          });
      },
      { rootMargin: '260px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [
    activeSearchQuery,
    searchResults,
    searchPage,
    loading,
    loadingMoreSearch,
    searchHasMore,
    onSearch,
  ]);

  const runInput = async (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    lastAutoResolvedRef.current = trimmed;

    setLoading(true);
    setError(null);
    setResolvedTrack(null);

    if (isLikelyYouTubeInput(trimmed)) {
      const res = await onResolveUrl(trimmed);
      setLoading(false);
      if (res.track) {
        setResolvedTrack(res.track);
        setSearchResults(null);
      } else {
        setError(res.errorMessage || 'Could not resolve this YouTube link.');
      }
      return;
    }

    const res = await onSearch(trimmed, 0);
    setLoading(false);
    if (res.errorCode === 'API_KEY_MISSING') {
      setApiKeyMissing(true);
      setError('Search is temporarily unavailable. Try pasting a YouTube link.');
      return;
    }
    if (res.errorMessage) {
      setError(res.errorMessage);
      return;
    }
    setActiveSearchQuery(trimmed);
    setRecentSearches(saveSearchQuery(trimmed));
    setSearchFocused(false);
    setSearchPage(0);
    setSearchHasMore(res.results.length > 0);
    setSearchResults(res.results);
    if (res.results.length === 0) {
      setError('No videos matched your search.');
    }
  };

  const handlePasteFromClipboard = async () => {
    if (!navigator.clipboard?.readText) return;
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        setError('Clipboard is empty.');
        return;
      }
      setQuery(text);
      await runInput(text);
    } catch {
      setError('Tap the search bar and paste your YouTube link.');
    }
  };

  const handleClear = () => {
    lastAutoResolvedRef.current = '';
    setQuery('');
    setResolvedTrack(null);
    setSearchResults(null);
    setError(null);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runInput(query);
  };

  const showingSearchOrLink = Boolean(resolvedTrack || searchResults !== null);
  const showSearchBar = searchOpen || showingSearchOrLink;

  return (
    <div className="flex flex-col gap-3 px-3 pb-5 pt-1.5 min-[360px]:gap-3.5 min-[360px]:px-4 md:px-6">
      {showSearchBar && (
        <div
          data-open="true"
          className="yuno-pop sticky top-0 z-10 -mx-3 flex flex-col gap-2 bg-[#0A0A0C]/95 px-3 pb-2 pt-1 backdrop-blur-md min-[360px]:-mx-4 min-[360px]:px-4 md:-mx-6 md:px-6"
        >
          {/* Unified Pill Search / Link Bar */}
          <form onSubmit={handleSubmit} className="relative">
            <div className="flex items-center gap-1.5 rounded-full border border-white/10 bg-[#141418] py-1 pl-3 pr-1 transition focus-within:border-[#FF0033] min-[360px]:gap-2 min-[360px]:pl-3.5">
              {isLikelyYouTubeInput(query) ? (
                <Link2 className="h-4 w-4 shrink-0 text-[#FF0033]" />
              ) : (
                <Search className="h-4 w-4 shrink-0 text-zinc-400" />
              )}
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => {
                  window.setTimeout(() => setSearchFocused(false), 160);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && !showingSearchOrLink) {
                    onCloseSearch?.();
                  }
                }}
                onChange={(e) => {
                  const val = e.target.value;
                  setQuery(val);
                  const trimmed = val.trim();
                  if (!trimmed) {
                    handleClear();
                    return;
                  }
                  if (
                    /^https?:\/\//i.test(trimmed) &&
                    isLikelyYouTubeInput(trimmed) &&
                    trimmed !== lastAutoResolvedRef.current
                  ) {
                    void runInput(trimmed);
                  }
                }}
                onPaste={(e) => {
                  const pasted = e.clipboardData.getData('text').trim();
                  if (isLikelyYouTubeInput(pasted) && pasted !== lastAutoResolvedRef.current) {
                    setTimeout(() => void runInput(pasted), 20);
                  }
                }}
                placeholder="Search YouTube or paste a link…"
                className="min-w-0 flex-1 bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none"
              />
              {(query || (!showingSearchOrLink && onCloseSearch)) && (
                <button
                  type="button"
                  onClick={() => {
                    if (query) {
                      handleClear();
                    } else {
                      onCloseSearch?.();
                    }
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-400 hover:bg-white/5 hover:text-white"
                  aria-label={query ? 'Clear input' : 'Close search'}
                >
                  <X className="h-4 w-4" />
                </button>
              )}
              <button
                type="submit"
                disabled={!query.trim() || loading}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#FF0033] text-white transition hover:bg-[#FF2A4B] disabled:opacity-40"
                aria-label="Search"
                title="Search"
              >
                {loading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ArrowRight className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </form>

          {/* Optional Quick Paste Chip */}
          {!query.trim() && supportsClipboardRead && (
            <div className="flex items-center">
              <button
                type="button"
                onClick={() => void handlePasteFromClipboard()}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#141418] px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:border-[#FF0033]/50 hover:text-white"
              >
                <ClipboardPaste className="h-3 w-3 text-[#FF0033]" />
                <span>Paste</span>
              </button>
            </div>
          )}

          {/* Locally Saved Recent Searches */}
          {!showingSearchOrLink &&
            !query.trim() &&
            searchFocused &&
            recentSearches.length > 0 && (
              <div className="yuno-fade-in rounded-2xl border border-white/10 bg-[#141418] p-2.5">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                    Recent Searches
                  </span>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setRecentSearches(clearSearchHistory())}
                    className="text-xs font-medium text-zinc-400 hover:text-[#FF2A4B]"
                  >
                    Clear
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {recentSearches.map((item) => (
                    <div
                      key={item}
                      className="inline-flex max-w-full items-center gap-1 rounded-full border border-white/10 bg-[#1E1E24] py-1 pl-2.5 pr-1.5 text-xs text-zinc-200"
                    >
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setQuery(item);
                          void runInput(item);
                        }}
                        className="inline-flex min-w-0 items-center gap-1.5 truncate hover:text-white"
                      >
                        <Clock className="h-3 w-3 shrink-0 text-zinc-400" />
                        <span className="truncate">{item}</span>
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => setRecentSearches(removeSearchQuery(item))}
                        className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-white"
                        aria-label={`Remove ${item}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
        </div>
      )}

      {error && (
        <div className="yuno-fade-in rounded-2xl border border-[#FF0033]/30 bg-[#FF0033]/10 px-4 py-3 text-sm text-red-200">
          {error}
        </div>
      )}

      {/* Direct Resolved YouTube Link Card */}
      {resolvedTrack && (
        <div className="yuno-scale-in overflow-hidden rounded-3xl border border-white/10 bg-[#141418] shadow-xl">
          <div className="relative aspect-video w-full bg-black">
            <img
              src={resolvedTrack.thumbnailUrl}
              alt={resolvedTrack.title}
              className="h-full w-full object-cover"
            />
            {resolvedTrack.durationSec !== null && (
              <span className="absolute bottom-2.5 right-2.5 rounded-lg bg-black/85 px-2 py-0.5 font-mono text-xs font-medium text-white">
                {formatDuration(resolvedTrack.durationSec)}
              </span>
            )}
          </div>
          <div className="p-4">
            <h3 className="line-clamp-2 text-base font-semibold text-white">
              {resolvedTrack.title}
            </h3>
            <p className="mt-1 text-xs text-zinc-400">
              {resolvedTrack.channelTitle}
            </p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => onPlayNow(resolvedTrack)}
                className="yuno-press flex flex-1 items-center justify-center gap-2 rounded-2xl bg-[#FF0033] py-3 text-sm font-medium text-white shadow-lg shadow-[#FF0033]/20 hover:bg-[#FF2A4B]"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Play on TV</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Search Results */}
      {searchResults && searchResults.length > 0 && (
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
              Search Results
            </span>
            <button
              type="button"
              onClick={handleClear}
              className="yuno-press flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-[#141418] text-zinc-300 hover:text-white"
              aria-label="Clear search"
              title="Clear"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {searchResults.map((track, idx) => (
              <TrackRow
                key={track.videoId}
                index={idx}
                track={track}
                isActive={track.videoId === currentVideoId}
                fav={isFavorite(track.videoId)}
                onPlay={() => onPlayNow(track)}
                onQueue={onAddToQueue ? () => onAddToQueue(track) : undefined}
                onToggleFav={() => onToggleFavorite(track)}
                onOpenChannel={onOpenChannel}
              />
            ))}
          </div>
          <div ref={searchSentinelRef} className="flex justify-center py-3">
            {loadingMoreSearch && (
              <Loader2 className="h-5 w-5 animate-spin text-[#FF0033]" />
            )}
          </div>
        </div>
      )}

      {/* Home Feed (YouTube Guest Mode: Category chips + Guest Feed, zero API quota) */}
      {!showingSearchOrLink && (
        <>
          {/* Category Chips */}
          <div className="-mx-3 flex items-center gap-1.5 overflow-x-auto px-3 pb-1 no-scrollbar min-[360px]:-mx-4 min-[360px]:px-4 md:-mx-6 md:px-6">
            {CATEGORIES.map((cat) => {
              const selected = categoryId === cat.id;
              return (
                <button
                  key={cat.id || 'all'}
                  type="button"
                  onClick={() => setCategoryId(cat.id)}
                  className={`yuno-press shrink-0 rounded-full px-3 py-1 text-[11px] font-medium ${
                    selected
                      ? 'bg-[#FF0033] text-white shadow-md shadow-[#FF0033]/25'
                      : 'border border-white/10 bg-[#141418] text-zinc-300 hover:text-white'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setFeedLoading(true);
                setFeedPage(0);
                void onFetchFeed(categoryId, 0)
                  .then((res) => {
                    if (!res.errorMessage) {
                      setFeedResults(res.results);
                      setFeedHasMore(res.results.length > 0);
                    }
                  })
                  .finally(() => setFeedLoading(false));
              }}
              disabled={feedLoading}
              className="yuno-press ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-[#141418] text-zinc-400 hover:text-white disabled:opacity-40"
              aria-label="Refresh feed"
              title="Refresh feed"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${feedLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {feedLoading ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <div
                  key={n}
                  style={{ animationDelay: `${n * 55}ms` }}
                  className="yuno-stagger flex flex-col gap-2.5"
                >
                  <div className="yuno-shimmer aspect-video w-full rounded-2xl" />
                  <div className="flex items-start gap-3 px-0.5">
                    <div className="yuno-shimmer h-9 w-9 shrink-0 rounded-full" />
                    <div className="flex-1 space-y-2 pt-0.5">
                      <div className="yuno-shimmer h-3.5 w-11/12 rounded" />
                      <div className="yuno-shimmer h-3 w-2/5 rounded" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
                {feedResults.map((track, idx) => (
                  <FeedCard
                    key={track.videoId}
                    index={idx}
                    track={track}
                    isActive={track.videoId === currentVideoId}
                    fav={isFavorite(track.videoId)}
                    onPlay={() => onPlayNow(track)}
                    onQueue={onAddToQueue ? () => onAddToQueue(track) : undefined}
                    onToggleFav={() => onToggleFavorite(track)}
                    onOpenChannel={onOpenChannel}
                  />
                ))}
              </div>
              <div ref={feedSentinelRef} className="flex justify-center py-3">
                {loadingMoreFeed && (
                  <Loader2 className="h-5 w-5 animate-spin text-[#FF0033]" />
                )}
              </div>
            </div>
          )}

          {!feedLoading && categoryId === '' && library.history.length > 0 && (
            <div className="mt-2 flex flex-col gap-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                Recently Watched
              </div>
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                {library.history.slice(0, 6).map((track, idx) => (
                  <TrackRow
                    key={`hist-${track.videoId}`}
                    index={idx}
                    track={track}
                    isActive={track.videoId === currentVideoId}
                    fav={isFavorite(track.videoId)}
                    onPlay={() => onPlayNow(track)}
                    onToggleFav={() => onToggleFavorite(track)}
                    onOpenChannel={onOpenChannel}
                  />
                ))}
              </div>
            </div>
          )}

          {!feedLoading && categoryId === '' && localMedia.length > 0 && (
            <div className="mt-2 flex flex-col gap-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                On This TV
              </div>
              {localMedia.slice(0, 6).map((track, idx) => (
                <TrackRow
                  key={`local-${track.videoId}`}
                  index={idx}
                  track={track}
                  isActive={track.videoId === currentVideoId}
                  fav={isFavorite(track.videoId)}
                  onPlay={() => onPlayNow(track)}
                  onToggleFav={() => onToggleFavorite(track)}
                  onOpenChannel={onOpenChannel}
                />
              ))}
              <div ref={feedSentinelRef} className="flex justify-center py-3">
                {loadingMoreFeed && (
                  <Loader2 className="h-5 w-5 animate-spin text-[#FF0033]" />
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function FeedCard({
  track,
  index = 0,
  isActive,
  fav,
  onPlay,
  onQueue,
  onToggleFav,
  onOpenChannel,
}: {
  track: VideoTrack;
  index?: number;
  isActive: boolean;
  fav: boolean;
  onPlay: () => void;
  onQueue?: () => void;
  onToggleFav: () => void;
  onOpenChannel: (channel: {
    channelId: string;
    title: string;
    thumbnailUrl?: string;
  }) => void;
}) {
  return (
    <div
      style={{ animationDelay: `${Math.min(index, 8) * 32}ms` }}
      className="yuno-stagger flex flex-col gap-2.5"
    >
      <button
        type="button"
        onClick={onPlay}
        className={`yuno-press relative block w-full overflow-hidden rounded-2xl border text-left ${
          isActive ? 'border-[#FF0033]/60' : 'border-white/5'
        }`}
        aria-label={`Play ${track.title}`}
      >
        <TrackThumbnail
          track={track}
          isActive={isActive}
          className="aspect-video w-full h-auto rounded-none"
        />
        {track.playlistId && (
          <span className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-md bg-black/80 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm">
            <ListMusic className="h-3 w-3 text-[#FF2A4B]" />
            <span>Mix / Playlist</span>
          </span>
        )}
      </button>

      <div className="flex items-start gap-2.5 px-0.5 min-[360px]:gap-3">
        <button
          type="button"
          onClick={() => {
            if (track.channelId) {
              onOpenChannel({
                channelId: track.channelId,
                title: track.channelTitle,
                thumbnailUrl: track.channelThumbnailUrl,
              });
            } else {
              onPlay();
            }
          }}
          className="yuno-press shrink-0 rounded-full"
          aria-label={track.channelTitle}
        >
          <ChannelAvatar
            title={track.channelTitle}
            src={track.channelThumbnailUrl}
          />
        </button>

        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={onPlay}
            className="line-clamp-2 w-full text-left text-[15px] font-medium leading-snug text-white"
          >
            {track.title}
          </button>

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
              className="mt-0.5 block max-w-full truncate text-left text-xs text-zinc-400 hover:text-white"
            >
              {track.channelTitle}
            </button>
          ) : (
            <div className="mt-0.5 truncate text-xs text-zinc-400">
              {track.channelTitle}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {onQueue && (
            <button
              type="button"
              onClick={onQueue}
              className="yuno-press flex h-9 w-9 items-center justify-center rounded-xl bg-[#141418] text-zinc-400 hover:text-white"
              aria-label="Add to queue"
              title="Add to queue"
            >
              <ListPlus className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onToggleFav}
            className={`yuno-press flex h-9 w-9 items-center justify-center rounded-xl bg-[#141418] ${
              fav ? 'text-[#FF0033]' : 'text-zinc-400 hover:text-white'
            }`}
            aria-label="Favorite"
          >
            <Heart className={`h-4 w-4 ${fav ? 'yuno-heart-pop fill-current' : ''}`} />
          </button>
        </div>
      </div>
    </div>
  );
}

function TrackRow({
  track,
  index = 0,
  isActive,
  fav,
  onPlay,
  onQueue,
  onToggleFav,
  onOpenChannel,
}: {
  track: VideoTrack;
  index?: number;
  isActive: boolean;
  fav: boolean;
  onPlay: () => void;
  onQueue?: () => void;
  onToggleFav: () => void;
  onOpenChannel: (channel: {
    channelId: string;
    title: string;
    thumbnailUrl?: string;
  }) => void;
}) {
  return (
    <div
      style={{ animationDelay: `${Math.min(index, 10) * 28}ms` }}
      className={`yuno-stagger yuno-press flex items-center gap-2 rounded-2xl border p-1.5 min-[360px]:gap-2.5 min-[360px]:p-2 ${
        isActive
          ? 'border-[#FF0033]/40 bg-[#1A1216]'
          : 'border-white/5 bg-[#141418]'
      }`}
    >
      <button
        type="button"
        onClick={onPlay}
        className="shrink-0 text-left"
        aria-label={`Play ${track.title}`}
      >
        <TrackThumbnail
          track={track}
          isActive={isActive}
          className="h-14 w-24 rounded-xl min-[360px]:h-16 min-[360px]:w-28"
        />
      </button>

      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={onPlay}
          className="line-clamp-2 w-full text-left text-sm font-medium leading-snug text-white"
        >
          {track.title}
        </button>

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
            className="mt-1 block max-w-full truncate text-left text-xs text-zinc-400 hover:text-white"
          >
            {track.channelTitle}
          </button>
        ) : (
          <div className="mt-1 truncate text-xs text-zinc-400">
            {track.channelTitle}
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {onQueue && (
          <button
            type="button"
            onClick={onQueue}
            className="yuno-press flex h-8 w-8 items-center justify-center rounded-xl bg-[#1E1E24] text-zinc-400 hover:text-white min-[360px]:h-9 min-[360px]:w-9"
            aria-label="Add to queue"
            title="Add to queue"
          >
            <ListPlus className="h-3.5 w-3.5 min-[360px]:h-4 min-[360px]:w-4" />
          </button>
        )}
        <button
          type="button"
          onClick={onToggleFav}
          className={`yuno-press flex h-8 w-8 items-center justify-center rounded-xl bg-[#1E1E24] min-[360px]:h-9 min-[360px]:w-9 ${
            fav ? 'text-[#FF0033]' : 'text-zinc-400 hover:text-white'
          }`}
          aria-label="Favorite"
        >
          <Heart className={`h-3.5 w-3.5 min-[360px]:h-4 min-[360px]:w-4 ${fav ? 'yuno-heart-pop fill-current' : ''}`} />
        </button>
      </div>
    </div>
  );
}
