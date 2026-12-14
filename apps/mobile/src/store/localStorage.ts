import type {
  LibrarySnapshot,
  PersistedSessionSeed,
  SessionState,
  SubscribedChannel,
  VideoTrack,
} from '@yuno/protocol';

const STORAGE_LOCAL_LIBRARY_KEY = 'yuno_local_library_v1';
const STORAGE_SESSION_CACHE_PREFIX = 'yuno_cached_session_v1:';
const STORAGE_LAST_SESSION_CACHE_KEY = 'yuno_cached_session_v1';
const STORAGE_SEARCH_HISTORY_KEY = 'yuno_search_history_v1';
const STORAGE_HOME_FEED_CACHE_KEY = 'yuno_cached_home_feed_v1';

const MAX_LOCAL_HISTORY = 100;
const MAX_LOCAL_FAVORITES = 200;
const MAX_SEARCH_HISTORY = 15;
const MAX_CACHED_HOME_FEED = 24;

export interface CachedSessionRecord {
  state: SessionState;
  seed: PersistedSessionSeed;
  savedAtMs: number;
}

function safeReadJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota / private browsing storage errors
  }
}

export function isLibraryEmpty(lib: LibrarySnapshot | null | undefined): boolean {
  if (!lib) return true;
  return (
    lib.history.length === 0 &&
    lib.favorites.length === 0 &&
    lib.channels.length === 0
  );
}

export function loadLocalLibrary(): LibrarySnapshot {
  const parsed = safeReadJson<Partial<LibrarySnapshot>>(STORAGE_LOCAL_LIBRARY_KEY);
  return {
    history: Array.isArray(parsed?.history)
      ? parsed.history.slice(0, MAX_LOCAL_HISTORY)
      : [],
    favorites: Array.isArray(parsed?.favorites)
      ? parsed.favorites.slice(0, MAX_LOCAL_FAVORITES)
      : [],
    channels: Array.isArray(parsed?.channels) ? parsed.channels : [],
  };
}

export function saveLocalLibrary(snapshot: LibrarySnapshot): void {
  safeWriteJson(STORAGE_LOCAL_LIBRARY_KEY, {
    history: snapshot.history.slice(0, MAX_LOCAL_HISTORY),
    favorites: snapshot.favorites.slice(0, MAX_LOCAL_FAVORITES),
    channels: snapshot.channels,
  });
}

export function recordLocalHistory(
  current: LibrarySnapshot,
  track: VideoTrack,
): LibrarySnapshot {
  const next: LibrarySnapshot = {
    ...current,
    history: [
      track,
      ...current.history.filter((t) => t.videoId !== track.videoId),
    ].slice(0, MAX_LOCAL_HISTORY),
  };
  saveLocalLibrary(next);
  return next;
}

export function mergeLibraries(
  primary: LibrarySnapshot,
  secondary: LibrarySnapshot,
): LibrarySnapshot {
  const historySeen = new Set(primary.history.map((t) => t.videoId));
  const history = [...primary.history];
  for (const t of secondary.history) {
    if (!historySeen.has(t.videoId)) {
      historySeen.add(t.videoId);
      history.push(t);
    }
  }

  const favSeen = new Set(primary.favorites.map((t) => t.videoId));
  const favorites = [...primary.favorites];
  for (const t of secondary.favorites) {
    if (!favSeen.has(t.videoId)) {
      favSeen.add(t.videoId);
      favorites.push(t);
    }
  }

  const chMap = new Map<string, SubscribedChannel>();
  for (const ch of primary.channels) {
    chMap.set(ch.channelId, ch);
  }
  for (const ch of secondary.channels) {
    const existing = chMap.get(ch.channelId);
    if (!existing || ch.followedAtMs > existing.followedAtMs) {
      chMap.set(ch.channelId, ch);
    }
  }

  return {
    history: history.slice(0, MAX_LOCAL_HISTORY),
    favorites: favorites.slice(0, MAX_LOCAL_FAVORITES),
    channels: Array.from(chMap.values()),
  };
}

export function sessionStateToSeed(state: SessionState): PersistedSessionSeed {
  const isPlaying =
    state.playback.status === 'PLAYING' ||
    state.playback.status === 'BUFFERING' ||
    state.playback.status === 'AD_BREAK';

  let positionSec = state.playback.positionSec;
  if (isPlaying) {
    const elapsedSec = Math.max(
      0,
      (Date.now() - state.playback.positionUpdatedAtMs) / 1000,
    );
    positionSec += elapsedSec;
    const maxDur =
      state.playback.durationSec ?? state.playback.currentItem?.track.durationSec;
    if (maxDur !== null && maxDur !== undefined) {
      positionSec = Math.min(positionSec, maxDur);
    }
  }

  return {
    currentItem: state.playback.currentItem,
    positionSec: Math.max(0, positionSec),
    wasPlaying: isPlaying,
    volume: state.playback.volume,
    muted: state.playback.muted,
    playbackRate: state.playback.playbackRate,
    captionsEnabled: state.playback.captionsEnabled,
    repeatMode: state.playback.repeatMode,
    autoplayEnabled: state.playback.autoplayEnabled,
    aspectMode: state.playback.aspectMode,
    queue: state.queue,
    savedAtMs: Date.now(),
  };
}

function getSessionCacheKey(tvKey: string | null): string {
  return tvKey
    ? `${STORAGE_SESSION_CACHE_PREFIX}${tvKey}`
    : STORAGE_LAST_SESSION_CACHE_KEY;
}

export function loadCachedSession(tvKey: string | null): CachedSessionRecord | null {
  const record =
    safeReadJson<CachedSessionRecord>(getSessionCacheKey(tvKey)) ??
    (tvKey ? safeReadJson<CachedSessionRecord>(STORAGE_LAST_SESSION_CACHE_KEY) : null);
  if (!record || !record.state || !record.seed) return null;
  return {
    ...record,
    state: {
      ...record.state,
      // Until live WS confirms connection, reflect offline screen state accurately
      screenConnected: false,
    },
  };
}

export function saveCachedSession(
  tvKey: string | null,
  state: SessionState,
): CachedSessionRecord {
  const record: CachedSessionRecord = {
    state,
    seed: sessionStateToSeed(state),
    savedAtMs: Date.now(),
  };
  safeWriteJson(getSessionCacheKey(tvKey), record);
  safeWriteJson(STORAGE_LAST_SESSION_CACHE_KEY, record);
  return record;
}

export function clearCachedSession(tvKey: string | null): void {
  try {
    if (tvKey) {
      localStorage.removeItem(getSessionCacheKey(tvKey));
    }
    localStorage.removeItem(STORAGE_LAST_SESSION_CACHE_KEY);
  } catch {
    // ignore
  }
}

export function loadSearchHistory(): string[] {
  const list = safeReadJson<unknown>(STORAGE_SEARCH_HISTORY_KEY);
  if (!Array.isArray(list)) return [];
  return list
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .slice(0, MAX_SEARCH_HISTORY);
}

export function saveSearchQuery(query: string): string[] {
  const clean = query.trim();
  if (!clean) return loadSearchHistory();
  const existing = loadSearchHistory();
  const next = [
    clean,
    ...existing.filter((q) => q.toLowerCase() !== clean.toLowerCase()),
  ].slice(0, MAX_SEARCH_HISTORY);
  safeWriteJson(STORAGE_SEARCH_HISTORY_KEY, next);
  return next;
}

export function removeSearchQuery(query: string): string[] {
  const next = loadSearchHistory().filter(
    (q) => q.toLowerCase() !== query.toLowerCase(),
  );
  safeWriteJson(STORAGE_SEARCH_HISTORY_KEY, next);
  return next;
}

export function clearSearchHistory(): string[] {
  try {
    localStorage.removeItem(STORAGE_SEARCH_HISTORY_KEY);
  } catch {
    // ignore
  }
  return [];
}

export function loadCachedHomeFeed(): VideoTrack[] | null {
  const list = safeReadJson<unknown>(STORAGE_HOME_FEED_CACHE_KEY);
  if (!Array.isArray(list) || list.length === 0) return null;
  return list as VideoTrack[];
}

export function saveCachedHomeFeed(tracks: VideoTrack[]): void {
  if (!Array.isArray(tracks) || tracks.length === 0) return;
  safeWriteJson(STORAGE_HOME_FEED_CACHE_KEY, tracks.slice(0, MAX_CACHED_HOME_FEED));
}
