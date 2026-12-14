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
const STORAGE_SERVER_URL_KEY = 'yuno_server_url';
const STORAGE_SAVED_TVS_KEY = 'yuno_saved_tvs_v1';
const STORAGE_ACTIVE_TV_KEY = 'yuno_active_tv_id';

export interface SavedTvProfile {
  id: string;
  name: string;
  serverUrl: string;
  token: string;
  deviceId: string;
}

export function normalizeServerUrl(raw?: string | null): string {
  const trimmed = raw?.trim().replace(/\/+$/, '') ?? '';
  if (!trimmed) return '';
  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `http://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (!parsed.port && !/^https:/i.test(withScheme)) {
      parsed.port = '7420';
    }
    return parsed.origin;
  } catch {
    return withScheme;
  }
}

function loadSavedTvs(): SavedTvProfile[] {
  try {
    const raw = localStorage.getItem(STORAGE_SAVED_TVS_KEY);
    if (raw) {
      const list = JSON.parse(raw) as SavedTvProfile[];
      if (Array.isArray(list)) return list;
    }
  } catch {
    // ignore
  }
  const legacyToken = localStorage.getItem(STORAGE_TOKEN_KEY);
  const legacyDeviceId = localStorage.getItem(STORAGE_DEVICE_ID_KEY);
  const legacyServer = localStorage.getItem(STORAGE_SERVER_URL_KEY) ?? '';
  if (legacyToken && legacyDeviceId) {
    return [
      {
        id: generateId(),
        name: legacyServer ? legacyServer.replace(/^https?:\/\//, '') : 'Current TV',
        serverUrl: legacyServer,
        token: legacyToken,
        deviceId: legacyDeviceId,
      },
    ];
  }
  return [];
}

function persistSavedTvs(list: SavedTvProfile[]) {
  try {
    localStorage.setItem(STORAGE_SAVED_TVS_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

export interface ActiveToast extends ToastPayload {
  id: string;
}

export function useYunoSession() {
  const [savedTvs, setSavedTvs] = useState<SavedTvProfile[]>(() => loadSavedTvs());
  const [activeTvId, setActiveTvId] = useState<string | null>(() => {
    const stored = localStorage.getItem(STORAGE_ACTIVE_TV_KEY);
    if (stored) return stored;
    const list = loadSavedTvs();
    return list[0]?.id ?? null;
  });
  const [token, setToken] = useState<string | null>(() => {
    const list = loadSavedTvs();
    const activeId = localStorage.getItem(STORAGE_ACTIVE_TV_KEY);
    const active = list.find((t) => t.id === activeId) ?? list[0];
    return active?.token ?? localStorage.getItem(STORAGE_TOKEN_KEY);
  });
  const [deviceId, setDeviceId] = useState<string | null>(() => {
    const list = loadSavedTvs();
    const activeId = localStorage.getItem(STORAGE_ACTIVE_TV_KEY);
    const active = list.find((t) => t.id === activeId) ?? list[0];
    return active?.deviceId ?? localStorage.getItem(STORAGE_DEVICE_ID_KEY);
  });
  const [serverUrl, setServerUrl] = useState<string>(() => {
    const list = loadSavedTvs();
    const activeId = localStorage.getItem(STORAGE_ACTIVE_TV_KEY);
    const active = list.find((t) => t.id === activeId) ?? list[0];
    const envDefault = normalizeServerUrl(
      (import.meta as unknown as { env?: Record<string, string | undefined> }).env
        ?.VITE_YUNO_SERVER_URL,
    );
    return (
      active?.serverUrl ||
      localStorage.getItem(STORAGE_SERVER_URL_KEY) ||
      envDefault ||
      ''
    );
  });
  const [session, setSession] = useState<SessionState | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [searchEnabled, setSearchEnabled] = useState(true);
  const [pairingBusy, setPairingBusy] = useState(false);
  const [pairError, setPairError] = useState<string | null>(null);
  const [toast, setToast] = useState<ActiveToast | null>(null);
  const [livePositionSec, setLivePositionSec] = useState(0);
  const [liveHomeFeed, setLiveHomeFeed] = useState<VideoTrack[] | null>(null);
  const [liveRelatedFeed, setLiveRelatedFeed] = useState<{
    videoId: string;
    playlistId?: string;
    playlistTitle?: string;
    playlistTracks: VideoTrack[];
    tracks: VideoTrack[];
  } | null>(null);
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

  const apiUrl = useCallback(
    (path: string) => (serverUrl ? `${serverUrl}${path}` : path),
    [serverUrl],
  );

  const unpair = useCallback(() => {
    if (token) {
      void fetch(apiUrl('/api/pair/disconnect'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        keepalive: true,
      }).catch(() => {});
    }
    localStorage.removeItem(STORAGE_TOKEN_KEY);
    localStorage.removeItem(STORAGE_DEVICE_ID_KEY);
    localStorage.removeItem(STORAGE_SERVER_URL_KEY);
    localStorage.removeItem(STORAGE_ACTIVE_TV_KEY);
    if (activeTvId) {
      setSavedTvs((prev) => {
        const next = prev.filter((t) => t.id !== activeTvId);
        persistSavedTvs(next);
        return next;
      });
    }
    clientRef.current?.stop();
    clientRef.current = null;
    setActiveTvId(null);
    setToken(null);
    setDeviceId(null);
    setSession(null);
    setLiveHomeFeed(null);
    setLiveRelatedFeed(null);
    setWsConnected(false);
  }, [activeTvId, token, apiUrl]);

  const switchTv = useCallback(
    (tvId: string) => {
      const target = savedTvs.find((t) => t.id === tvId);
      if (!target) return;
      clientRef.current?.stop();
      clientRef.current = null;
      localStorage.setItem(STORAGE_ACTIVE_TV_KEY, target.id);
      localStorage.setItem(STORAGE_TOKEN_KEY, target.token);
      localStorage.setItem(STORAGE_DEVICE_ID_KEY, target.deviceId);
      localStorage.setItem(STORAGE_SERVER_URL_KEY, target.serverUrl);
      setActiveTvId(target.id);
      setToken(target.token);
      setDeviceId(target.deviceId);
      setServerUrl(target.serverUrl);
      setSession(null);
      setLiveHomeFeed(null);
      setLiveRelatedFeed(null);
      setWsConnected(false);
    },
    [savedTvs],
  );

  const removeTv = useCallback(
    (tvId: string) => {
      if (tvId === activeTvId) {
        unpair();
        return;
      }
      const target = savedTvs.find((t) => t.id === tvId);
      if (target) {
        const base = target.serverUrl.replace(/\/+$/, '');
        void fetch(`${base}/api/pair/disconnect`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${target.token}` },
          keepalive: true,
        }).catch(() => {});
      }
      setSavedTvs((prev) => {
        const next = prev.filter((t) => t.id !== tvId);
        persistSavedTvs(next);
        return next;
      });
    },
    [activeTvId, unpair],
  );

  const startAddingTv = useCallback(() => {
    clientRef.current?.stop();
    clientRef.current = null;
    setToken(null);
    setDeviceId(null);
    setSession(null);
    setLiveHomeFeed(null);
    setLiveRelatedFeed(null);
    setWsConnected(false);
    setPairError(null);
  }, []);

  const pairWithCode = useCallback(
    async (
      pairCode: string,
      deviceName?: string,
      targetServerUrl?: string,
    ): Promise<boolean> => {
      setPairingBusy(true);
      setPairError(null);
      const normalizedServer = normalizeServerUrl(
        targetServerUrl !== undefined ? targetServerUrl : serverUrl,
      );
      const exchangeEndpoint = normalizedServer
        ? `${normalizedServer}/api/pair/exchange`
        : '/api/pair/exchange';

      try {
        const res = await fetch(exchangeEndpoint, {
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
          setPairError(body.error?.message || 'Could not pair with TV.');
          return false;
        }

        const profileId = generateId();
        const label = normalizedServer
          ? normalizedServer.replace(/^https?:\/\//, '')
          : 'YouTube TV';
        const profile: SavedTvProfile = {
          id: profileId,
          name: label,
          serverUrl: normalizedServer,
          token: body.deviceToken,
          deviceId: body.deviceId,
        };

        setSavedTvs((prev) => {
          const next = [
            profile,
            ...prev.filter((t) => t.serverUrl !== normalizedServer),
          ];
          persistSavedTvs(next);
          return next;
        });

        localStorage.setItem(STORAGE_ACTIVE_TV_KEY, profileId);
        localStorage.setItem(STORAGE_TOKEN_KEY, body.deviceToken);
        localStorage.setItem(STORAGE_DEVICE_ID_KEY, body.deviceId);
        localStorage.setItem(STORAGE_SERVER_URL_KEY, normalizedServer);

        setActiveTvId(profileId);
        setServerUrl(normalizedServer);
        setDeviceId(body.deviceId);
        setToken(body.deviceToken);
        return true;
      } catch {
        setPairError('Unable to reach TV Core. Check TV address & Wi-Fi.');
        return false;
      } finally {
        setPairingBusy(false);
      }
    },
    [serverUrl],
  );

  // Auto-pair when opened via TV QR code (?pair=CODE&server=URL)
  useEffect(() => {
    const url = new URL(window.location.href);
    const code = url.searchParams.get('pair');
    const serverParam = url.searchParams.get('server');
    if (code && code.trim().length >= 4) {
      url.searchParams.delete('pair');
      url.searchParams.delete('server');
      window.history.replaceState({}, '', url.pathname + url.search);
      void pairWithCode(code, guessDeviceName(), serverParam ?? undefined);
    }
  }, [pairWithCode]);

  // Fetch initial session & search capability, then connect WS
  useEffect(() => {
    if (!token) return;

    let cancelled = false;
    fetch(apiUrl('/api/session'), {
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
          if (data.state.deviceName && activeTvId) {
            setSavedTvs((prev) => {
              const updated = prev.map((t) =>
                t.id === activeTvId ? { ...t, name: data.state.deviceName } : t,
              );
              persistSavedTvs(updated);
              return updated;
            });
          }
        }
      })
      .catch(() => {});

    const client = new MobileWsClient(
      token,
      {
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
          } else {
            const raw = msg as unknown as {
              type?: string;
              payload?: {
                kind?: 'home' | 'related';
                videoId?: string;
                playlistId?: string;
                playlistTitle?: string;
                playlistTracks?: VideoTrack[];
                tracks?: VideoTrack[];
              };
            };
            if (raw.type === 'feed.updated' && Array.isArray(raw.payload?.tracks)) {
              if (raw.payload.kind === 'home') {
                setLiveHomeFeed(raw.payload.tracks);
              } else if (raw.payload.kind === 'related' && raw.payload.videoId) {
                setLiveRelatedFeed({
                  videoId: raw.payload.videoId,
                  playlistId: raw.payload.playlistId,
                  playlistTitle: raw.payload.playlistTitle,
                  playlistTracks: Array.isArray(raw.payload.playlistTracks)
                    ? raw.payload.playlistTracks
                    : [],
                  tracks: raw.payload.tracks,
                });
              }
            }
          }
        },
      },
      serverUrl,
    );
    clientRef.current = client;
    client.start();

    const syncSessionNow = () => {
      if (cancelled) return;
      clientRef.current?.reconnectNow(true);
      fetch(apiUrl('/api/session'), {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then(async (res) => {
          if (res.status === 401) {
            unpair();
            return;
          }
          if (!res.ok) return;
          const data = (await res.json()) as { state?: SessionState };
          if (!cancelled && data.state) {
            setSession(data.state);
            setLivePositionSec(data.state.playback.positionSec);
          }
        })
        .catch(() => {});
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncSessionNow();
      }
    };
    window.addEventListener('focus', syncSessionNow);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      window.removeEventListener('focus', syncSessionNow);
      document.removeEventListener('visibilitychange', handleVisibility);
      client.stop();
      if (clientRef.current === client) {
        clientRef.current = null;
      }
    };
  }, [token, serverUrl, activeTvId, apiUrl, unpair, showToast]);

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
        apiUrl(`/api/search?q=${encodeURIComponent(query)}&page=${page}`),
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
      const res = await fetch(apiUrl('/api/resolve'), {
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
      const res = await fetch(apiUrl('/api/library'), {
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
      const res = await fetch(apiUrl('/api/media/list'), {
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
    async (
      videoId: string,
    ): Promise<{
      tracks: VideoTrack[];
      playlistId?: string;
      playlistTitle?: string;
      playlistTracks: VideoTrack[];
    }> => {
      if (!token || !videoId) return { tracks: [], playlistTracks: [] };
      try {
        const res = await fetch(
          apiUrl(`/api/related?videoId=${encodeURIComponent(videoId)}`),
          { headers: { Authorization: `Bearer ${token}` } },
        );
        if (!res.ok) return { tracks: [], playlistTracks: [] };
        const body = (await res.json()) as {
          results?: VideoTrack[];
          playlistId?: string;
          playlistTitle?: string;
          playlistTracks?: VideoTrack[];
        };
        return {
          tracks: body.results ?? [],
          playlistId: body.playlistId,
          playlistTitle: body.playlistTitle,
          playlistTracks: body.playlistTracks ?? [],
        };
      } catch {
        return { tracks: [], playlistTracks: [] };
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
      const res = await fetch(apiUrl(`/api/feed${qs ? `?${qs}` : ''}`), {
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
        apiUrl(`/api/channel/${encodeURIComponent(channelId)}/videos`),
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
      const res = await fetch(apiUrl('/api/library/favorites/toggle'), {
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
      const res = await fetch(apiUrl('/api/library/channels/toggle'), {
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
    const res = await fetch(apiUrl('/api/library/history'), {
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
    serverUrl,
    savedTvs,
    activeTvId,
    session,
    wsConnected,
    searchEnabled,
    pairingBusy,
    pairError,
    toast,
    livePositionSec,
    liveHomeFeed,
    liveRelatedFeed,
    library,
    localMedia,
    mediaDir,
    pairWithCode,
    switchTv,
    removeTv,
    startAddingTv,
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
