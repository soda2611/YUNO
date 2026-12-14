import type {
  LibrarySnapshot,
  PersistedSessionSeed,
  SessionState,
  StoredPairedDevice,
} from '@yuno/protocol';
import { generateId } from '../utils/id';

const STORAGE_ROOM_ID_KEY = 'yuno_screen_room_id';
const STORAGE_SESSION_KEY = 'yuno_screen_session_v1';
const STORAGE_LIBRARY_KEY = 'yuno_screen_library_v1';
const STORAGE_PAIRED_DEVICES_KEY = 'yuno_screen_paired_devices_v1';

export interface ScreenSessionBackup {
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
    // ignore storage errors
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

export function getScreenRoomId(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const paramRoom = params.get('roomId')?.trim();
    if (paramRoom) {
      localStorage.setItem(STORAGE_ROOM_ID_KEY, paramRoom);
      return paramRoom;
    }

    const host = window.location.hostname;
    const isLocalHost =
      host === '127.0.0.1' || host === 'localhost' || host === '::1';
    if (isLocalHost) {
      return null;
    }

    const existing = localStorage.getItem(STORAGE_ROOM_ID_KEY);
    if (existing) return existing;
    const created = generateId();
    localStorage.setItem(STORAGE_ROOM_ID_KEY, created);
    return created;
  } catch {
    return null;
  }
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

export function loadCachedScreenSession(): ScreenSessionBackup | null {
  const backup = safeReadJson<ScreenSessionBackup>(STORAGE_SESSION_KEY);
  if (!backup || !backup.state || !backup.seed) return null;
  return {
    ...backup,
    state: {
      ...backup.state,
      screenConnected: false,
    },
  };
}

export function saveCachedScreenSession(state: SessionState): ScreenSessionBackup {
  const backup: ScreenSessionBackup = {
    state,
    seed: sessionStateToSeed(state),
    savedAtMs: Date.now(),
  };
  safeWriteJson(STORAGE_SESSION_KEY, backup);
  return backup;
}

export function loadCachedScreenLibrary(): LibrarySnapshot {
  const parsed = safeReadJson<Partial<LibrarySnapshot>>(STORAGE_LIBRARY_KEY);
  return {
    history: Array.isArray(parsed?.history) ? parsed.history.slice(0, 100) : [],
    favorites: Array.isArray(parsed?.favorites) ? parsed.favorites.slice(0, 200) : [],
    channels: Array.isArray(parsed?.channels) ? parsed.channels : [],
  };
}

export function saveCachedScreenLibrary(lib: LibrarySnapshot): void {
  safeWriteJson(STORAGE_LIBRARY_KEY, {
    history: lib.history.slice(0, 100),
    favorites: lib.favorites.slice(0, 200),
    channels: lib.channels,
  });
}

export function loadCachedPairedDevices(): StoredPairedDevice[] {
  const list = safeReadJson<unknown>(STORAGE_PAIRED_DEVICES_KEY);
  return Array.isArray(list) ? (list as StoredPairedDevice[]) : [];
}

export function saveCachedPairedDevices(devices: StoredPairedDevice[]): void {
  if (!Array.isArray(devices)) return;
  safeWriteJson(STORAGE_PAIRED_DEVICES_KEY, devices);
}
