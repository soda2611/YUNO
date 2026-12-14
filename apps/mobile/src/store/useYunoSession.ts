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
import {
  clearCachedSession,
  isLibraryEmpty,
  loadCachedHomeFeed,
  loadCachedSession,
  loadLocalLibrary,
  recordLocalHistory,
  saveCachedHomeFeed,
  saveCachedSession,
  saveLocalLibrary,
  sessionStateToSeed,
} from './localStorage';

type CommandPayloadMap = {
  [K in MobileCommand as K['type']]: K['payload'];
};

const STORAGE_TOKEN_KEY = 'yuno_device_token';
const STORAGE_DEVICE_ID_KEY = 'yuno_device_id';
const STORAGE_SERVER_URL_KEY = 'yuno_server_url';
const STORAGE_ROOM_ID_KEY = 'yuno_room_id';
const STORAGE_SAVED_TVS_KEY = 'yuno_saved_tvs_v1';
const STORAGE_ACTIVE_TV_KEY = 'yuno_active_tv_id';

export interface SavedTvProfile {
  id: string;
  name: string;
  serverUrl: string;
  token: string;
  deviceId: string;
  roomId?: string;
  deviceName?: string;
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
  const legacyRoomId = localStorage.getItem(STORAGE_ROOM_ID_KEY) ?? undefined;
  if (legacyToken && legacyDeviceId) {
    return [
      {
        id: generateId(),
        name: legacyServer ? legacyServer.replace(/^https?:\/\//, '') : 'Current TV',
        serverUrl: legacyServer,
        token: legacyToken,
        deviceId: legacyDeviceId,
        roomId: legacyRoomId,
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
  const [session, setSession] = useState<SessionState | null>(() => {
    const storedActiveId = localStorage.getItem(STORAGE_ACTIVE_TV_KEY);
    const list = loadSavedTvs();
    const resolvedId = storedActiveId ?? list[0]?.id ?? null;
    const hasToken = Boolean(
      (list.find((t) => t.id === resolvedId) ?? list[0])?.token ??
        localStorage.getItem(STORAGE_TOKEN_KEY),
    );
    if (!hasToken) return null;
    return loadCachedSession(resolvedId)?.state ?? null;
  });
  const [wsConnected, setWsConnected] = useState(false);
  const [searchEnabled, setSearchEnabled] = useState(true);
  const [pairingBusy, setPairingBusy] = useState(false);
  const [pairError, setPairError] = useState<string | null>(null);
  const [toast, setToast] = useState<ActiveToast | null>(null);
  const [livePositionSec, setLivePositionSec] = useState<number>(() => {
    const storedActiveId = localStorage.getItem(STORAGE_ACTIVE_TV_KEY);
    const list = loadSavedTvs();
    const resolvedId = storedActiveId ?? list[0]?.id ?? null;
    return loadCachedSession(resolvedId)?.state.playback.positionSec ?? 0;
  });
  const [liveHomeFeed, setLiveHomeFeed] = useState<VideoTrack[] | null>(() =>
    loadCachedHomeFeed(),
  );
  const [liveRelatedFeed, setLiveRelatedFeed] = useState<{
    videoId: string;
    playlistId?: string;
    playlistTitle?: string;
    playlistTracks: VideoTrack[];
    tracks: VideoTrack[];
  } | null>(null);
  const [library, setLibrary] = useState<LibrarySnapshot>(() =>
    loadLocalLibrary(),
  );
  const [localMedia, setLocalMedia] = useState<VideoTrack[]>([]);
  const [mediaDir, setMediaDir] = useState<string>('./media');

  const clientRef = useRef<MobileWsClient | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const savedTvsRef = useRef<SavedTvProfile[]>(savedTvs);
  savedTvsRef.current = savedTvs;
  const activeTvIdRef = useRef<string | null>(activeTvId);
  activeTvIdRef.current = activeTvId;
  const sessionRef = useRef<SessionState | null>(session);
  sessionRef.current = session;
  const libraryRef = useRef<LibrarySnapshot>(library);
  libraryRef.current = library;
  const lastSessionPersistRef = useRef<{ atMs: number; sig: string }>({
    atMs: 0,
    sig: '',
  });
  const resumePromiseRef = useRef<Promise<boolean> | null>(null);
  const lastRecordedTrackIdRef = useRef<string | null>(null);

  const persistSessionSnapshot = useCallback(
    (nextState: SessionState, force = false) => {
      const now = Date.now();
      const sig = `${nextState.playback.currentItem?.queueItemId ?? ''}|${nextState.playback.status}|${nextState.queue.length}|${nextState.playback.volume}|${nextState.playback.muted}`;
      if (
        force ||
        sig !== lastSessionPersistRef.current.sig ||
        now - lastSessionPersistRef.current.atMs >= 1000
      ) {
        lastSessionPersistRef.current = { atMs: now, sig };
        saveCachedSession(activeTvIdRef.current, nextState);
      }
    },
    [],
  );

  const updateSessionState = useCallback(
    (nextState: SessionState, forcePersist = false) => {
      if (
        sessionRef.current?.activeApp &&
        nextState.activeApp !== sessionRef.current.activeApp
      ) {
        setLiveHomeFeed(null);
      }
      setSession(nextState);
      setLivePositionSec(nextState.playback.positionSec);
      persistSessionSnapshot(nextState, forcePersist);

      const activeTrack = nextState.playback.currentItem?.track;
      if (activeTrack && activeTrack.videoId !== lastRecordedTrackIdRef.current) {
        lastRecordedTrackIdRef.current = activeTrack.videoId;
        setLibrary((prev) => recordLocalHistory(prev, activeTrack));
      }
    },
    [persistSessionSnapshot],
  );

  const updateLibraryState = useCallback((nextLib: LibrarySnapshot) => {
    setLibrary(nextLib);
    saveLocalLibrary(nextLib);
  }, []);

  useEffect(() => {
    const flushSession = () => {
      if (sessionRef.current && activeTvIdRef.current) {
        saveCachedSession(activeTvIdRef.current, sessionRef.current);
      }
    };
    window.addEventListener('pagehide', flushSession);
    window.addEventListener('beforeunload', flushSession);
    return () => {
      window.removeEventListener('pagehide', flushSession);
      window.removeEventListener('beforeunload', flushSession);
    };
  }, []);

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
    localStorage.removeItem(STORAGE_ROOM_ID_KEY);
    localStorage.removeItem(STORAGE_ACTIVE_TV_KEY);
    clearCachedSession(activeTvId);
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
    setLiveRelatedFeed(null);
    setWsConnected(false);
  }, [activeTvId, token, apiUrl]);

  const tryResumeOrUnpair = useCallback(async (): Promise<boolean> => {
    if (resumePromiseRef.current) {
      return resumePromiseRef.current;
    }

    const promise = (async (): Promise<boolean> => {
      const currentTvId = activeTvIdRef.current;
      const profile =
        savedTvsRef.current.find((t) => t.id === currentTvId) ??
        savedTvsRef.current[0];
      const roomId =
        profile?.roomId ?? localStorage.getItem(STORAGE_ROOM_ID_KEY) ?? '';
      const activeToken = profile?.token ?? token;
      const activeDeviceId = profile?.deviceId ?? deviceId;

      if (!roomId || roomId === 'default' || !activeToken || !activeDeviceId) {
        unpair();
        return false;
      }

      const cachedRecord = loadCachedSession(currentTvId);
      const seed = sessionRef.current
        ? sessionStateToSeed(sessionRef.current)
        : cachedRecord?.seed;
      const localLib = libraryRef.current;

      try {
        const res = await fetch(apiUrl('/api/pair/resume'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            roomId,
            deviceId: activeDeviceId,
            deviceToken: activeToken,
            deviceName: profile?.deviceName || guessDeviceName(),
            ...(seed ? { session: seed } : {}),
            ...(!isLibraryEmpty(localLib) ? { library: localLib } : {}),
          }),
        });

        if (res.status === 401 || res.status === 400) {
          unpair();
          return false;
        }
        if (!res.ok) {
          // Transient server error (e.g. cold start); keep local session and retry later
          return false;
        }

        const data = (await res.json()) as {
          state?: SessionState;
          library?: LibrarySnapshot;
        };
        if (data.state) {
          updateSessionState(data.state, true);
        }
        if (data.library && !isLibraryEmpty(data.library)) {
          updateLibraryState(data.library);
        }
        clientRef.current?.reconnectNow(true);
        return true;
      } catch {
        // Network offline or server restarting; preserve local credentials & data
        return false;
      }
    })();

    resumePromiseRef.current = promise;
    try {
      return await promise;
    } finally {
      if (resumePromiseRef.current === promise) {
        resumePromiseRef.current = null;
      }
    }
  }, [apiUrl, deviceId, token, unpair, updateLibraryState, updateSessionState]);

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
      if (target.roomId) {
        localStorage.setItem(STORAGE_ROOM_ID_KEY, target.roomId);
      } else {
        localStorage.removeItem(STORAGE_ROOM_ID_KEY);
      }
      setActiveTvId(target.id);
      setToken(target.token);
      setDeviceId(target.deviceId);
      setServerUrl(target.serverUrl);
      setSession(loadCachedSession(target.id)?.state ?? null);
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
          roomId?: string;
          deviceId?: string;
          deviceToken?: string;
          deviceName?: string;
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
          roomId: body.roomId,
          deviceName: body.deviceName || deviceName || guessDeviceName(),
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
        if (body.roomId) {
          localStorage.setItem(STORAGE_ROOM_ID_KEY, body.roomId);
        }

        setActiveTvId(profileId);
        setServerUrl(normalizedServer);
        setDeviceId(body.deviceId);
        setToken(body.deviceToken);
        return true;
      } catch {
        setPairError('Unable to reach TV. Please check your connection.');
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
          await tryResumeOrUnpair();
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as {
          roomId?: string;
          state: SessionState;
          searchEnabled: boolean;
        };
        if (!cancelled) {
          updateSessionState(data.state, true);
          setSearchEnabled(data.searchEnabled);
          if (data.roomId) {
            localStorage.setItem(STORAGE_ROOM_ID_KEY, data.roomId);
          }
          if ((data.state.deviceName || data.roomId) && activeTvId) {
            setSavedTvs((prev) => {
              const updated = prev.map((t) =>
                t.id === activeTvId
                  ? {
                      ...t,
                      name: data.state.deviceName || t.name,
                      roomId: data.roomId || t.roomId,
                    }
                  : t,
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
        onUnauthorized: () => void tryResumeOrUnpair(),
        onMessage: (msg) => {
          if (msg.type === 'session.snapshot') {
            updateSessionState(msg.payload.state);
          } else if (msg.type === 'library.updated') {
            updateLibraryState(msg.payload.library);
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
                saveCachedHomeFeed(raw.payload.tracks);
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
            await tryResumeOrUnpair();
            return;
          }
          if (!res.ok) return;
          const data = (await res.json()) as {
            roomId?: string;
            state?: SessionState;
          };
          if (!cancelled && data.state) {
            updateSessionState(data.state, true);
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
  }, [
    token,
    serverUrl,
    activeTvId,
    apiUrl,
    tryResumeOrUnpair,
    showToast,
    updateSessionState,
    updateLibraryState,
  ]);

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
      if (type === 'cmd.open_app') {
        const appId = (payload as { appId?: string }).appId;
        if (appId) {
          setSession((prev) => (prev ? { ...prev, activeApp: appId } : prev));
        }
      } else if (type === 'cmd.set_gamepad_profile') {
        const profile = (payload as { profile?: SessionState['gamepadProfile'] }).profile;
        if (profile) {
          setSession((prev) => (prev ? { ...prev, gamepadProfile: profile } : prev));
        }
      }
      const id = clientRef.current?.sendCommand(
        type,
        payload,
        session?.stateVersion,
      );
      if (!id) {
        showToast({ level: 'warn', message: 'Reconnecting to TV…' });
        return;
      }

      try {
        navigator.vibrate?.(8);
      } catch {
        // ignore unsupported vibration
      }

      // Optimistic UI update so remote feels instant even over cloud relay
      setSession((prev) => {
        if (!prev) return prev;
        const now = Date.now();
        const pb = prev.playback;
        switch (type) {
          case 'cmd.play':
            if (!pb.currentItem && prev.queue.length === 0) return prev;
            return {
              ...prev,
              playback: { ...pb, status: 'PLAYING', positionUpdatedAtMs: now },
            };
          case 'cmd.pause':
            if (!pb.currentItem) return prev;
            return {
              ...prev,
              playback: {
                ...pb,
                status: 'PAUSED',
                positionSec: livePositionSec,
                positionUpdatedAtMs: now,
              },
            };
          case 'cmd.seek': {
            const p = payload as CommandPayloadMap['cmd.seek'];
            setLivePositionSec(p.positionSec);
            return {
              ...prev,
              playback: { ...pb, positionSec: p.positionSec, positionUpdatedAtMs: now },
            };
          }
          case 'cmd.set_volume': {
            const p = payload as CommandPayloadMap['cmd.set_volume'];
            return {
              ...prev,
              playback: { ...pb, volume: p.volume, muted: false },
            };
          }
          case 'cmd.set_mute': {
            const p = payload as CommandPayloadMap['cmd.set_mute'];
            return {
              ...prev,
              playback: { ...pb, muted: p.muted },
            };
          }
          case 'cmd.set_playback_rate': {
            const p = payload as CommandPayloadMap['cmd.set_playback_rate'];
            return {
              ...prev,
              playback: { ...pb, playbackRate: p.rate },
            };
          }
          case 'cmd.set_captions': {
            const p = payload as CommandPayloadMap['cmd.set_captions'];
            return {
              ...prev,
              playback: { ...pb, captionsEnabled: p.enabled },
            };
          }
          case 'cmd.set_repeat': {
            const p = payload as CommandPayloadMap['cmd.set_repeat'];
            return {
              ...prev,
              playback: { ...pb, repeatMode: p.mode },
            };
          }
          case 'cmd.set_autoplay': {
            const p = payload as CommandPayloadMap['cmd.set_autoplay'];
            return {
              ...prev,
              playback: { ...pb, autoplayEnabled: p.enabled },
            };
          }
          case 'cmd.set_aspect_mode': {
            const p = payload as CommandPayloadMap['cmd.set_aspect_mode'];
            return {
              ...prev,
              playback: { ...pb, aspectMode: p.mode },
            };
          }
          case 'cmd.set_sponsor_block': {
            const p = payload as CommandPayloadMap['cmd.set_sponsor_block'];
            return {
              ...prev,
              playback: { ...pb, sponsorBlockEnabled: p.enabled },
            };
          }
          case 'cmd.set_sleep_timer': {
            const p = payload as CommandPayloadMap['cmd.set_sleep_timer'];
            return {
              ...prev,
              playback: {
                ...pb,
                sleepTimerMode: p.mode,
                sleepTimerEndsAtMs:
                  p.mode === 'duration'
                    ? now + (p.minutes ?? 30) * 60_000
                    : null,
              },
            };
          }
          case 'cmd.open_app': {
            const p = payload as CommandPayloadMap['cmd.open_app'];
            return {
              ...prev,
              activeApp: p.appId,
            };
          }
          case 'cmd.queue_remove': {
            const p = payload as CommandPayloadMap['cmd.queue_remove'];
            return {
              ...prev,
              queue: prev.queue.filter((item) => item.queueItemId !== p.queueItemId),
            };
          }
          case 'cmd.queue_clear':
            return {
              ...prev,
              queue: [],
            };
          default:
            return prev;
        }
      });
    },
    [livePositionSec, session?.stateVersion, showToast],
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
        if (res.status === 401) void tryResumeOrUnpair();
        return {
          results: [],
          errorCode: body.error?.code,
          errorMessage: body.error?.message || 'Search failed.',
        };
      }
      return { results: body.results ?? [] };
    },
    [apiUrl, token, tryResumeOrUnpair],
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
        if (res.status === 401) void tryResumeOrUnpair();
        return { errorMessage: body.error?.message || 'Could not resolve YouTube link.' };
      }
      return { track: body.track };
    },
    [apiUrl, token, tryResumeOrUnpair],
  );

  const refreshLibrary = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch(apiUrl('/api/library'), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        void tryResumeOrUnpair();
        return;
      }
      if (!res.ok) return;
      const snap = (await res.json()) as LibrarySnapshot;
      const localLib = libraryRef.current;

      // If server restarted with an empty library while this device has local data,
      // push the device's local history/favorites/channels back to re-hydrate the server.
      if (isLibraryEmpty(snap) && !isLibraryEmpty(localLib)) {
        try {
          const syncRes = await fetch(apiUrl('/api/library/sync'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify(localLib),
          });
          if (syncRes.ok) {
            const synced = (await syncRes.json()) as LibrarySnapshot;
            updateLibraryState(synced);
            return;
          }
        } catch {
          // Keep local library intact on network error
        }
        return;
      }

      updateLibraryState(snap);
    } catch {
      // Keep local library intact on transient network errors
    }
  }, [apiUrl, token, tryResumeOrUnpair, updateLibraryState]);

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

  useEffect(() => {
    if (!token || !wsConnected) return;
    void refreshLibrary();
  }, [token, wsConnected, refreshLibrary]);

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
        if (res.status === 401) void tryResumeOrUnpair();
        return {
          results: [],
          errorCode: body.error?.code,
          errorMessage: body.error?.message || 'Failed to load feed.',
        };
      }
      return { results: body.results ?? [] };
    },
    [apiUrl, token, tryResumeOrUnpair],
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
        if (res.status === 401) void tryResumeOrUnpair();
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
    [apiUrl, token, tryResumeOrUnpair],
  );

  const toggleFavorite = useCallback(
    async (track: VideoTrack) => {
      // Update local library immediately so favorites survive reloads/offline periods
      const wasFav = libraryRef.current.favorites.some(
        (t) => t.videoId === track.videoId,
      );
      const optimistic: LibrarySnapshot = {
        ...libraryRef.current,
        favorites: wasFav
          ? libraryRef.current.favorites.filter((t) => t.videoId !== track.videoId)
          : [track, ...libraryRef.current.favorites],
      };
      updateLibraryState(optimistic);
      showToast({
        level: 'info',
        message: !wasFav ? 'Saved to Favorites' : 'Removed from Favorites',
      });

      if (!token) return;
      try {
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
          updateLibraryState(body.library);
        }
      } catch {
        // Keep optimistic local update
      }
    },
    [apiUrl, token, showToast, updateLibraryState],
  );

  const toggleChannel = useCallback(
    async (channel: { channelId: string; title: string; thumbnailUrl?: string }) => {
      const wasFollowing = libraryRef.current.channels.some(
        (c) => c.channelId === channel.channelId,
      );
      const optimistic: LibrarySnapshot = {
        ...libraryRef.current,
        channels: wasFollowing
          ? libraryRef.current.channels.filter(
              (c) => c.channelId !== channel.channelId,
            )
          : [
              {
                channelId: channel.channelId,
                title: channel.title,
                thumbnailUrl: channel.thumbnailUrl,
                followedAtMs: Date.now(),
              },
              ...libraryRef.current.channels,
            ],
      };
      updateLibraryState(optimistic);
      showToast({
        level: 'info',
        message: !wasFollowing
          ? `Following ${channel.title}`
          : `Unfollowed ${channel.title}`,
      });

      if (!token) return;
      try {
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
          updateLibraryState(body.library);
        }
      } catch {
        // Keep optimistic local update
      }
    },
    [apiUrl, token, showToast, updateLibraryState],
  );

  const clearHistory = useCallback(async () => {
    const optimistic: LibrarySnapshot = {
      ...libraryRef.current,
      history: [],
    };
    updateLibraryState(optimistic);
    if (!token) return;
    try {
      const res = await fetch(apiUrl('/api/library/history'), {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const body = (await res.json()) as { library: LibrarySnapshot };
        updateLibraryState(body.library);
      }
    } catch {
      // Keep local cleared history
    }
  }, [apiUrl, token, updateLibraryState]);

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
