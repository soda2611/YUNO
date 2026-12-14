import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  LibrarySnapshot,
  MobileCommand,
  MobileCommandType,
  SessionState,
  ToastPayload,
  VideoTrack,
} from '@yuno/protocol';
import { MobileWsClient } from '../ws/mobileClient';
import { generateId } from '../utils/id';

type CommandPayloadMap = {
  [K in MobileCommand as K['type']]: K['payload'];
};

const STORAGE_TOKEN_KEY = 'yuno_device_token';
const STORAGE_DEVICE_ID_KEY = 'yuno_device_id';

export interface ActiveToast extends ToastPayload {
  id: string;
}

export function useYunoSession() {
  const [token, setToken] = useState<string | null>(() =>
    localStorage.getItem(STORAGE_TOKEN_KEY),
  );
  const [deviceId, setDeviceId] = useState<string | null>(() =>
    localStorage.getItem(STORAGE_DEVICE_ID_KEY),
  );
  const [session, setSession] = useState<SessionState | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [searchEnabled, setSearchEnabled] = useState(true);
  const [pairingBusy, setPairingBusy] = useState(false);
  const [pairError, setPairError] = useState<string | null>(null);
  const [toast, setToast] = useState<ActiveToast | null>(null);
  const [livePositionSec, setLivePositionSec] = useState(0);
  const [library, setLibrary] = useState<LibrarySnapshot>({
    history: [],
    favorites: [],
    channels: [],
  });
  const [localMedia, setLocalMedia] = useState<VideoTrack[]>([]);
  const [mediaDir, setMediaDir] = useState<string>('./media');

  const clientRef = useRef<MobileWsClient | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((payload: ToastPayload) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ ...payload, id: generateId() });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3200);
  }, []);

  const unpair = useCallback(() => {
    localStorage.removeItem(STORAGE_TOKEN_KEY);
    localStorage.removeItem(STORAGE_DEVICE_ID_KEY);
    clientRef.current?.stop();
    clientRef.current = null;
    setToken(null);
    setDeviceId(null);
    setSession(null);
    setWsConnected(false);
  }, []);

  const pairWithCode = useCallback(
    async (pairCode: string, deviceName?: string): Promise<boolean> => {
      setPairingBusy(true);
      setPairError(null);
      try {
        const res = await fetch('/api/pair/exchange', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pairCode, deviceName }),
        });
        const body = (await res.json()) as {
          deviceId?: string;
          deviceToken?: string;
          error?: { message?: string };
        };
        if (!res.ok || !body.deviceToken || !body.deviceId) {
          setPairError(body.error?.message || 'Could not pair with YUNO.');
          return false;
        }
        localStorage.setItem(STORAGE_TOKEN_KEY, body.deviceToken);
        localStorage.setItem(STORAGE_DEVICE_ID_KEY, body.deviceId);
        setDeviceId(body.deviceId);
        setToken(body.deviceToken);
        return true;
      } catch {
        setPairError('Unable to reach YUNO Core on your local Wi-Fi.');
        return false;
      } finally {
        setPairingBusy(false);
      }
    },
    [],
  );

  // Auto-pair when opened via TV QR code (?pair=CODE)
  useEffect(() => {
    const url = new URL(window.location.href);
    const code = url.searchParams.get('pair');
    if (code && code.trim().length >= 4) {
      url.searchParams.delete('pair');
      window.history.replaceState({}, '', url.pathname + url.search);
      void pairWithCode(code, guessDeviceName());
    }
  }, [pairWithCode]);

  // Fetch initial session & search capability, then connect WS
  useEffect(() => {
    if (!token) return;

    let cancelled = false;
    fetch('/api/session', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (res) => {
        if (res.status === 401) {
          unpair();
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as {
          state: SessionState;
          searchEnabled: boolean;
        };
        if (!cancelled) {
          setSession(data.state);
          setSearchEnabled(data.searchEnabled);
          setLivePositionSec(data.state.playback.positionSec);
        }
      })
      .catch(() => {});

    const client = new MobileWsClient(token, {
      onOpen: () => setWsConnected(true),
      onClose: () => setWsConnected(false),
      onUnauthorized: () => unpair(),
      onMessage: (msg) => {
        if (msg.type === 'session.snapshot') {
          setSession(msg.payload.state);
          setLivePositionSec(msg.payload.state.playback.positionSec);
        } else if (msg.type === 'session.toast') {
          showToast(msg.payload);
        } else if (msg.type === 'cmd.ack' && !msg.payload.ok && msg.payload.error) {
          showToast({ level: 'error', message: msg.payload.error.message });
        }
      },
    });
    clientRef.current = client;
    client.start();

    return () => {
      cancelled = true;
      client.stop();
      if (clientRef.current === client) {
        clientRef.current = null;
      }
    };
  }, [token, unpair, showToast]);

  // Smooth local playback position interpolation between Core sync ticks
  useEffect(() => {
    if (!session) return;
    const { playback } = session;
    setLivePositionSec(playback.positionSec);
    if (playback.status !== 'PLAYING') return;

    const timer = window.setInterval(() => {
      const elapsed = Math.max(
        0,
        (Date.now() - playback.positionUpdatedAtMs) / 1000,
      );
      const next = playback.positionSec + elapsed;
      const maxDur = playback.durationSec ?? playback.currentItem?.track.durationSec;
      setLivePositionSec(
        maxDur !== null && maxDur !== undefined ? Math.min(next, maxDur) : next,
      );
    }, 250);

    return () => window.clearInterval(timer);
  }, [session]);

  const sendCommand = useCallback(
    <T extends MobileCommandType>(type: T, payload: CommandPayloadMap[T]) => {
      const id = clientRef.current?.sendCommand(
        type,
        payload,
        session?.stateVersion,
      );
      if (!id) {
        showToast({ level: 'warn', message: 'Reconnecting to YUNO…' });
      }
    },
    [session?.stateVersion, showToast],
  );

  const searchVideos = useCallback(
    async (
      query: string,
      page = 0,
    ): Promise<{ results: VideoTrack[]; errorCode?: string; errorMessage?: string }> => {
      if (!token) {
        return { results: [], errorCode: 'UNAUTHORIZED', errorMessage: 'Not paired.' };
      }
      const res = await fetch(
        `/api/search?q=${encodeURIComponent(query)}&page=${page}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      const body = (await res.json()) as {
        results?: VideoTrack[];
        error?: { code?: string; message?: string };
      };
      if (!res.ok) {
        if (res.status === 401) unpair();
        return {
          results: [],
          errorCode: body.error?.code,
          errorMessage: body.error?.message || 'Search failed.',
        };
      }
      return { results: body.results ?? [] };
    },
    [token, unpair],
  );

  const resolveUrl = useCallback(
    async (
      input: string,
    ): Promise<{ track?: VideoTrack; errorMessage?: string }> => {
      if (!token) return { errorMessage: 'Not paired.' };
      const res = await fetch('/api/resolve', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ input }),
      });
      const body = (await res.json()) as {
        track?: VideoTrack;
        error?: { message?: string };
      };
      if (!res.ok || !body.track) {
        if (res.status === 401) unpair();
        return { errorMessage: body.error?.message || 'Could not resolve YouTube link.' };
      }
      return { track: body.track };
    },
    [token, unpair],
  );

  const refreshLibrary = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/library', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const snap = (await res.json()) as LibrarySnapshot;
        setLibrary(snap);
      }
    } catch {
      // ignore transient network errors
    }
  }, [token]);

  const refreshLocalMedia = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/media/list', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const body = (await res.json()) as {
          results?: VideoTrack[];
          mediaDir?: string;
        };
        setLocalMedia(body.results ?? []);
        if (body.mediaDir) setMediaDir(body.mediaDir);
      }
    } catch {
      // ignore
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    void refreshLibrary();
    void refreshLocalMedia();
  }, [token, refreshLibrary, refreshLocalMedia]);

  const currentTrackId = session?.playback.currentItem?.track.videoId;
  useEffect(() => {
    if (!token || !currentTrackId) return;
    void refreshLibrary();
  }, [token, currentTrackId, refreshLibrary]);

  const fetchRelated = useCallback(
    async (videoId: string): Promise<VideoTrack[]> => {
      if (!token || !videoId) return [];
      try {
        const res = await fetch(
          `/api/related?videoId=${encodeURIComponent(videoId)}`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        if (!res.ok) return [];
        const body = (await res.json()) as { results?: VideoTrack[] };
        return body.results ?? [];
      } catch {
        return [];
      }
    },
    [token],
  );

  const fetchFeed = useCallback(
    async (
      categoryId?: string,
      page = 0,
    ): Promise<{ results: VideoTrack[]; errorCode?: string; errorMessage?: string }> => {
      if (!token) {
        return { results: [], errorCode: 'UNAUTHORIZED', errorMessage: 'Not paired.' };
      }
      const params = new URLSearchParams();
      if (categoryId) params.set('category', categoryId);
      if (page > 0) params.set('page', String(page));
      const qs = params.toString();
      const res = await fetch(`/api/feed${qs ? `?${qs}` : ''}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = (await res.json()) as {
        results?: VideoTrack[];
        error?: { code?: string; message?: string };
      };
      if (!res.ok) {
        if (res.status === 401) unpair();
        return {
          results: [],
          errorCode: body.error?.code,
          errorMessage: body.error?.message || 'Failed to load feed.',
        };
      }
      return { results: body.results ?? [] };
    },
    [token, unpair],
  );

  const fetchChannelVideos = useCallback(
    async (
      channelId: string,
    ): Promise<{
      channelTitle?: string;
      videos: VideoTrack[];
      errorMessage?: string;
    }> => {
      if (!token) return { videos: [], errorMessage: 'Not paired.' };
      const res = await fetch(
        `/api/channel/${encodeURIComponent(channelId)}/videos`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const body = (await res.json()) as {
        channelTitle?: string;
        videos?: VideoTrack[];
        error?: { message?: string };
      };
      if (!res.ok) {
        if (res.status === 401) unpair();
        return {
          videos: [],
          errorMessage: body.error?.message || 'Could not load channel videos.',
        };
      }
      return {
        channelTitle: body.channelTitle,
        videos: body.videos ?? [],
      };
    },
    [token, unpair],
  );

  const toggleFavorite = useCallback(
    async (track: VideoTrack) => {
      if (!token) return;
      const res = await fetch('/api/library/favorites/toggle', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(track),
      });
      if (res.ok) {
        const body = (await res.json()) as {
          favorited: boolean;
          library: LibrarySnapshot;
        };
        setLibrary(body.library);
        showToast({
          level: 'info',
          message: body.favorited
            ? `Saved to Favorites`
            : `Removed from Favorites`,
        });
      }
    },
    [token, showToast],
  );

  const toggleChannel = useCallback(
    async (channel: { channelId: string; title: string; thumbnailUrl?: string }) => {
      if (!token) return;
      const res = await fetch('/api/library/channels/toggle', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(channel),
      });
      if (res.ok) {
        const body = (await res.json()) as {
          following: boolean;
          library: LibrarySnapshot;
        };
        setLibrary(body.library);
        showToast({
          level: 'info',
          message: body.following
            ? `Following ${channel.title}`
            : `Unfollowed ${channel.title}`,
        });
      }
    },
    [token, showToast],
  );

  const clearHistory = useCallback(async () => {
    if (!token) return;
    const res = await fetch('/api/library/history', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const body = (await res.json()) as { library: LibrarySnapshot };
      setLibrary(body.library);
    }
  }, [token]);

  const isFavorite = useCallback(
    (videoId: string) => library.favorites.some((t) => t.videoId === videoId),
    [library.favorites],
  );

  const isFollowing = useCallback(
    (channelId: string) =>
      library.channels.some((c) => c.channelId === channelId),
    [library.channels],
  );

  return {
    isPaired: Boolean(token),
    deviceId,
    session,
    wsConnected,
    searchEnabled,
    pairingBusy,
    pairError,
    toast,
    livePositionSec,
    library,
    localMedia,
    mediaDir,
    pairWithCode,
    unpair,
    sendCommand,
    searchVideos,
    resolveUrl,
    fetchFeed,
    fetchRelated,
    fetchChannelVideos,
    toggleFavorite,
    toggleChannel,
    clearHistory,
    refreshLocalMedia,
    isFavorite,
    isFollowing,
    showToast,
  };
}

function guessDeviceName(): string {
  const ua = navigator.userAgent;
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android Phone';
  return 'Phone Controller';
}
