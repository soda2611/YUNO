import { YUNO_SERVER_URL } from './config.js';

const CORE_HTTP_BASE = YUNO_SERVER_URL.replace(/\/+$/, '');
const CORE_WS_BASE = CORE_HTTP_BASE.replace(/^http(s?):/, 'ws$1:');
const HOME_OS_URL = `${CORE_HTTP_BASE}/screen/?ext=1`;
const YOUTUBE_HOME_URL = 'https://www.youtube.com/';
const YTMUSIC_URL = 'https://music.youtube.com/';
const GAMES_OS_URL = `${CORE_HTTP_BASE}/screen/?ext=1&app=games`;
const IDLE_SCREEN_URL = HOME_OS_URL;
const LOCAL_MEDIA_SCREEN_URL = `${CORE_HTTP_BASE}/screen/?ext=1`;

let tvRoomId = null;
let screenToken = null;

async function getTvRoomId() {
  if (tvRoomId) return tvRoomId;
  try {
    const data = await chrome.storage.local.get(['yuno_tv_room_id']);
    if (typeof data.yuno_tv_room_id === 'string' && data.yuno_tv_room_id) {
      tvRoomId = data.yuno_tv_room_id;
      return tvRoomId;
    }
    tvRoomId = makeId();
    await chrome.storage.local.set({ yuno_tv_room_id: tvRoomId });
  } catch {
    tvRoomId = tvRoomId || makeId();
  }
  return tvRoomId;
}

let tvModeEnabled = false;
let autoAttach = true;
let tvTabId = null;
let suppressedTabId = null;
let ws = null;
let wsConnected = false;
let replacedByScreen = false;
let reconnectAttempt = 0;
let reconnectTimer = null;
let keepaliveTimer = null;
let ablyWs = null;
let ablyDisabled = false;
let ablyReconnectTimer = null;
let ablyRefreshTimer = null;
let lastAblySeek = null;
const seenCommandIds = [];

function markCommandSeen(commandId) {
  if (typeof commandId !== 'string' || !commandId) return false;
  if (seenCommandIds.includes(commandId)) return true;
  seenCommandIds.push(commandId);
  if (seenCommandIds.length > 64) {
    seenCommandIds.shift();
  }
  return false;
}
let sessionId = 'yuno-ext';
let latestSession = null;
let cachedSessionSeed = null;
let cachedLibrary = { history: [], favorites: [], channels: [] };
let cachedPairedDevices = [];
let hasRestoredCurrentConnection = false;
let lastDevicesSig = '';
let lastLocalSessionSaveAt = 0;
let pendingLoad = null;
let lastPairingCode = null;
let ensureTabPromise = null;

function makeId() {
  return crypto.randomUUID();
}

function isLibraryEmpty(lib) {
  if (!lib) return true;
  return (
    (!Array.isArray(lib.history) || lib.history.length === 0) &&
    (!Array.isArray(lib.favorites) || lib.favorites.length === 0) &&
    (!Array.isArray(lib.channels) || lib.channels.length === 0)
  );
}

function sessionStateToSeed(state) {
  if (!state?.playback) return null;
  const status = state.playback.status;
  const isPlaying =
    status === 'PLAYING' || status === 'BUFFERING' || status === 'AD_BREAK';
  let positionSec = Number(state.playback.positionSec) || 0;
  if (isPlaying && state.playback.positionUpdatedAtMs) {
    const elapsed = Math.max(0, (Date.now() - state.playback.positionUpdatedAtMs) / 1000);
    positionSec += elapsed;
    const maxDur =
      state.playback.durationSec ?? state.playback.currentItem?.track?.durationSec;
    if (typeof maxDur === 'number' && Number.isFinite(maxDur)) {
      positionSec = Math.min(positionSec, maxDur);
    }
  }
  return {
    currentItem: state.playback.currentItem ?? null,
    positionSec: Math.max(0, positionSec),
    wasPlaying: isPlaying,
    volume: typeof state.playback.volume === 'number' ? state.playback.volume : 80,
    muted: Boolean(state.playback.muted),
    playbackRate: state.playback.playbackRate ?? 1,
    captionsEnabled: Boolean(state.playback.captionsEnabled),
    repeatMode: state.playback.repeatMode ?? 'off',
    autoplayEnabled: state.playback.autoplayEnabled ?? true,
    aspectMode: state.playback.aspectMode ?? 'contain',
    queue: Array.isArray(state.queue) ? state.queue : [],
    savedAtMs: Date.now(),
  };
}

async function persistSessionBackup(state, force = false) {
  if (!state) return;
  const now = Date.now();
  if (!force && now - lastLocalSessionSaveAt < 1500) return;
  lastLocalSessionSaveAt = now;
  const seed = sessionStateToSeed(state);
  if (seed) cachedSessionSeed = seed;
  try {
    await chrome.storage.local.set({
      yuno_tv_session_backup: {
        sessionId: state.sessionId || sessionId,
        latestSession: state,
        sessionSeed: cachedSessionSeed,
        updatedAtMs: now,
      },
    });
  } catch {
    // ignore storage errors
  }
}

async function persistLibraryBackup(lib) {
  if (!lib || typeof lib !== 'object') return;
  cachedLibrary = {
    history: Array.isArray(lib.history) ? lib.history.slice(0, 100) : [],
    favorites: Array.isArray(lib.favorites) ? lib.favorites.slice(0, 200) : [],
    channels: Array.isArray(lib.channels) ? lib.channels : [],
  };
  try {
    await chrome.storage.local.set({
      yuno_tv_library_backup: cachedLibrary,
    });
  } catch {
    // ignore storage errors
  }
}

async function persistPairedDevicesBackup(devices) {
  if (!Array.isArray(devices)) return;
  cachedPairedDevices = devices;
  try {
    await chrome.storage.local.set({
      yuno_tv_paired_devices: cachedPairedDevices,
    });
  } catch {
    // ignore storage errors
  }
}

async function saveState() {
  try {
    await chrome.storage.session.set({ tvModeEnabled, tvTabId, screenToken });
  } catch {
    // ignore
  }
}

async function restoreState() {
  try {
    const [sessionData, localData] = await Promise.all([
      chrome.storage.session.get(['tvModeEnabled', 'tvTabId', 'screenToken']),
      chrome.storage.local.get([
        'autoAttach',
        'yuno_tv_session_backup',
        'yuno_tv_library_backup',
        'yuno_tv_paired_devices',
      ]),
    ]);
    tvModeEnabled = Boolean(sessionData.tvModeEnabled);
    tvTabId = typeof sessionData.tvTabId === 'number' ? sessionData.tvTabId : null;
    if (typeof sessionData.screenToken === 'string' && sessionData.screenToken) {
      screenToken = sessionData.screenToken;
    }
    if (typeof localData.autoAttach === 'boolean') {
      autoAttach = localData.autoAttach;
    } else {
      autoAttach = true;
    }
    if (localData.yuno_tv_session_backup && typeof localData.yuno_tv_session_backup === 'object') {
      const backup = localData.yuno_tv_session_backup;
      if (!latestSession && backup.latestSession) {
        latestSession = backup.latestSession;
      }
      if (!cachedSessionSeed && backup.sessionSeed) {
        cachedSessionSeed = backup.sessionSeed;
      }
      if (backup.sessionId && sessionId === 'yuno-ext') {
        sessionId = backup.sessionId;
      }
    }
    if (
      localData.yuno_tv_library_backup &&
      typeof localData.yuno_tv_library_backup === 'object' &&
      isLibraryEmpty(cachedLibrary)
    ) {
      cachedLibrary = {
        history: Array.isArray(localData.yuno_tv_library_backup.history)
          ? localData.yuno_tv_library_backup.history
          : [],
        favorites: Array.isArray(localData.yuno_tv_library_backup.favorites)
          ? localData.yuno_tv_library_backup.favorites
          : [],
        channels: Array.isArray(localData.yuno_tv_library_backup.channels)
          ? localData.yuno_tv_library_backup.channels
          : [],
      };
    }
    if (
      Array.isArray(localData.yuno_tv_paired_devices) &&
      cachedPairedDevices.length === 0
    ) {
      cachedPairedDevices = localData.yuno_tv_paired_devices;
    }
  } catch {
    // ignore
  }
}

async function ensureScreenToken(forceRefresh = false) {
  if (screenToken && !forceRefresh) return screenToken;
  try {
    const room = await getTvRoomId();
    const res = await fetch(
      `${CORE_HTTP_BASE}/api/screen/bootstrap?roomId=${encodeURIComponent(room)}`,
    );
    if (!res.ok) return screenToken;
    const boot = await res.json();
    if (boot?.screenToken) {
      screenToken = boot.screenToken;
      sessionId = boot.sessionId || sessionId;
      await saveState();
    }
  } catch {
    // ignore
  }
  return screenToken;
}

async function screenHeaders(extra = {}) {
  const room = await getTvRoomId();
  await ensureScreenToken(false);
  return {
    'x-yuno-room': room,
    ...(screenToken ? { 'x-yuno-screen-token': screenToken } : {}),
    ...extra,
  };
}

async function isCoreOnline() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${CORE_HTTP_BASE}/api/health`, {
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLatestScreenState() {
  try {
    const room = await getTvRoomId();
    const res = await fetch(
      `${CORE_HTTP_BASE}/api/screen/state?roomId=${encodeURIComponent(room)}`,
      { headers: await screenHeaders() },
    );
    if (res.ok) {
      const data = await res.json();
      if (data?.state) {
        latestSession = data.state;
      }
    }
  } catch {
    // ignore
  }
  return latestSession;
}

async function fetchScreenLibrary() {
  try {
    const room = await getTvRoomId();
    const res = await fetch(
      `${CORE_HTTP_BASE}/api/screen/library?roomId=${encodeURIComponent(room)}`,
      { headers: await screenHeaders() },
    );
    if (res.ok) {
      const lib = await res.json();
      if (!isLibraryEmpty(lib)) {
        void persistLibraryBackup(lib);
        return lib;
      }
      if (!isLibraryEmpty(cachedLibrary)) {
        return cachedLibrary;
      }
      return lib;
    }
  } catch {
    // ignore
  }
  return cachedLibrary;
}

async function pullServerBackup() {
  try {
    const room = await getTvRoomId();
    const res = await fetch(
      `${CORE_HTTP_BASE}/api/screen/backup?roomId=${encodeURIComponent(room)}`,
      { headers: await screenHeaders() },
    );
    if (!res.ok) return;
    const backup = await res.json();
    if (Array.isArray(backup.pairedDevices)) {
      await persistPairedDevicesBackup(backup.pairedDevices);
    }
    if (backup.library && !isLibraryEmpty(backup.library)) {
      await persistLibraryBackup(backup.library);
    }
    if (backup.session) {
      cachedSessionSeed = backup.session;
      await chrome.storage.local.set({
        yuno_tv_session_backup: {
          sessionId: backup.sessionId || sessionId,
          latestSession,
          sessionSeed: cachedSessionSeed,
          updatedAtMs: Date.now(),
        },
      });
    }
  } catch {
    // ignore
  }
}

async function restoreBackupToServer() {
  await restoreState();
  const hasSeed = Boolean(
    cachedSessionSeed &&
      (cachedSessionSeed.currentItem ||
        (Array.isArray(cachedSessionSeed.queue) && cachedSessionSeed.queue.length > 0)),
  );
  const hasLib = !isLibraryEmpty(cachedLibrary);
  const hasDevices = cachedPairedDevices.length > 0;
  if (!hasSeed && !hasLib && !hasDevices) {
    hasRestoredCurrentConnection = true;
    void pullServerBackup();
    return;
  }

  try {
    const room = await getTvRoomId();
    const res = await fetch(
      `${CORE_HTTP_BASE}/api/screen/restore?roomId=${encodeURIComponent(room)}`,
      {
        method: 'POST',
        headers: await screenHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          ...(hasSeed ? { session: cachedSessionSeed } : {}),
          ...(hasLib ? { library: cachedLibrary } : {}),
          ...(hasDevices ? { pairedDevices: cachedPairedDevices } : {}),
        }),
      },
    );
    if (res.ok) {
      const data = await res.json();
      if (data?.state) {
        latestSession = data.state;
        void persistSessionBackup(data.state, true);
      }
      if (data?.library && !isLibraryEmpty(data.library)) {
        void persistLibraryBackup(data.library);
      }
      hasRestoredCurrentConnection = true;
      void pullServerBackup();
    }
  } catch {
    // ignore transient errors; keep local backup intact for next reconnect
  }
}

async function fetchScreenQrSvg() {
  try {
    const room = await getTvRoomId();
    const res = await fetch(
      `${CORE_HTTP_BASE}/api/screen/qr?roomId=${encodeURIComponent(room)}&ts=${Date.now()}`,
      { cache: 'no-store' },
    );
    if (res.ok) return await res.text();
  } catch {
    // ignore
  }
  return '';
}

function sendWs(type, payload) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(
    JSON.stringify({
      v: 1,
      type,
      messageId: makeId(),
      sessionId,
      timestampMs: Date.now(),
      payload,
    }),
  );
}

async function setTvWindowFullscreen(tabId, enabled) {
  if (tabId === null || tabId === undefined) return;
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab?.windowId === undefined) return;
    await chrome.windows.update(tab.windowId, {
      state: enabled ? 'fullscreen' : 'normal',
    });
  } catch {
    // ignore if window API unavailable
  }
}

function isSameYoutubeTarget(currentUrl, targetUrl) {
  if (!currentUrl || !targetUrl) return false;
  if (currentUrl === targetUrl) return true;
  try {
    const cur = new URL(currentUrl);
    const tgt = new URL(targetUrl);
    if (tgt.origin === 'https://www.youtube.com' && tgt.pathname === '/') {
      return cur.origin === 'https://www.youtube.com' && cur.pathname === '/';
    }
    if (tgt.pathname.startsWith('/screen') && cur.origin === tgt.origin && cur.pathname === tgt.pathname) {
      return (cur.searchParams.get('app') || '') === (tgt.searchParams.get('app') || '');
    }
  } catch {
    // ignore
  }
  return false;
}

async function findExistingYoutubeTab() {
  try {
    const tabs = await chrome.tabs.query({
      url: [
        'https://www.youtube.com/*',
        'https://music.youtube.com/*',
        `${CORE_HTTP_BASE}/screen/*`,
      ],
    });
    if (!Array.isArray(tabs) || tabs.length === 0) return null;
    const activeInCurrentWin = tabs.find((t) => t.active && t.id !== undefined);
    if (activeInCurrentWin) return activeInCurrentWin;
    return tabs.find((t) => t.id !== undefined) ?? null;
  } catch {
    return null;
  }
}

async function ensureTvTab(targetUrl, focusTab = false) {
  if (ensureTabPromise) {
    return ensureTabPromise;
  }

  ensureTabPromise = (async () => {
    if (tvTabId !== null) {
      try {
        const existing = await chrome.tabs.get(tvTabId);
        if (existing && existing.id !== undefined) {
          const updateProps = {};
          if (targetUrl && !isSameYoutubeTarget(existing.url, targetUrl)) {
            updateProps.url = targetUrl;
          }
          if (focusTab) {
            updateProps.active = true;
          }
          if (Object.keys(updateProps).length > 0) {
            await chrome.tabs.update(tvTabId, updateProps);
          }
          return tvTabId;
        }
      } catch {
        tvTabId = null;
      }
    }

    const existingYtTab = await findExistingYoutubeTab();
    if (existingYtTab && existingYtTab.id !== undefined) {
      tvTabId = existingYtTab.id;
      const updateProps = {};
      if (targetUrl && !isSameYoutubeTarget(existingYtTab.url, targetUrl)) {
        updateProps.url = targetUrl;
      }
      if (focusTab) {
        updateProps.active = true;
      }
      if (Object.keys(updateProps).length > 0) {
        await chrome.tabs.update(tvTabId, updateProps);
      }
      await saveState();
      return tvTabId;
    }

    const created = await chrome.tabs.create({
      url: targetUrl || IDLE_SCREEN_URL,
      active: true,
    });
    tvTabId = created.id ?? null;
    await saveState();
    return tvTabId;
  })();

  try {
    return await ensureTabPromise;
  } finally {
    ensureTabPromise = null;
  }
}

async function sendToTvTab(message) {
  if (tvTabId === null) return;
  try {
    await chrome.tabs.sendMessage(tvTabId, message);
  } catch {
    // content script may still be loading after navigation
  }
}

async function navigateToTvApp(appId, customUrl) {
  pendingLoad = null;
  if (appId === 'youtube') {
    const ytTarget =
      typeof customUrl === 'string' && /^https:\/\/(www|m)\.youtube\.com\//i.test(customUrl)
        ? customUrl
        : YOUTUBE_HOME_URL;
    await ensureTvTab(ytTarget, true);
  } else if (appId === 'ytmusic') {
    const ytmTarget =
      typeof customUrl === 'string' && /^https:\/\/music\.youtube\.com\//i.test(customUrl)
        ? customUrl
        : YTMUSIC_URL;
    await ensureTvTab(ytmTarget, true);
  } else if (appId === 'games') {
    const gameUrl =
      typeof customUrl === 'string' && customUrl.trim()
        ? `${GAMES_OS_URL}&game=${encodeURIComponent(customUrl.trim())}`
        : GAMES_OS_URL;
    await ensureTvTab(gameUrl, true);
  } else if (appId === 'web' && typeof customUrl === 'string' && /^https?:\/\//i.test(customUrl)) {
    await ensureTvTab(customUrl, true);
  } else {
    await ensureTvTab(HOME_OS_URL, true);
  }
}

async function handleCoreDirective(msg) {
  if (markCommandSeen(msg?.commandId)) return;
  switch (msg.type) {
    case 'screen.state_sync': {
      const prevTrackId = latestSession?.playback?.currentItem?.track?.videoId ?? '';
      const prevQueueLen = latestSession?.queue?.length ?? 0;
      const nextState = msg.payload.state;
      latestSession = nextState;
      const nextTrackId = nextState?.playback?.currentItem?.track?.videoId ?? '';
      const nextQueueLen = nextState?.queue?.length ?? 0;
      const forceSave = prevTrackId !== nextTrackId || prevQueueLen !== nextQueueLen;
      void persistSessionBackup(nextState, forceSave);

      const devicesSig = Array.isArray(nextState?.connectedDevices)
        ? nextState.connectedDevices
            .map((d) => d.deviceId)
            .sort()
            .join(',')
        : '';
      if (hasRestoredCurrentConnection && devicesSig !== lastDevicesSig) {
        lastDevicesSig = devicesSig;
        void pullServerBackup();
      }

      const nextCode = nextState?.pairing?.code;
      if (nextCode && nextCode !== lastPairingCode) {
        lastPairingCode = nextCode;
        void fetchScreenQrSvg().then((qrSvg) => {
          if (qrSvg) {
            void sendToTvTab({ type: 'yuno.qr_updated', qrSvg });
          }
        });
      }
      await sendToTvTab({ type: 'yuno.directive', msg });
      break;
    }
    case 'library.updated': {
      if (msg.payload?.library) {
        void persistLibraryBackup(msg.payload.library);
      }
      break;
    }
    case 'screen.load': {
      pendingLoad = msg.payload;
      if (msg.payload.source === 'local') {
        await ensureTvTab(LOCAL_MEDIA_SCREEN_URL);
        await sendToTvTab({ type: 'yuno.directive', msg });
      } else {
        const listPart = msg.payload.playlistId
          ? `&list=${encodeURIComponent(msg.payload.playlistId)}`
          : '';
        const hostBase =
          latestSession?.activeApp === 'ytmusic'
            ? 'https://music.youtube.com'
            : 'https://www.youtube.com';
        const watchUrl = `${hostBase}/watch?v=${encodeURIComponent(
          msg.payload.videoId,
        )}${listPart}`;
        let alreadyOnVideo = false;
        if (tvTabId !== null) {
          try {
            const tab = await chrome.tabs.get(tvTabId);
            if (
              tab.url &&
              tab.url.includes(`v=${msg.payload.videoId}`) &&
              (!msg.payload.playlistId ||
                tab.url.includes(`list=${msg.payload.playlistId}`))
            ) {
              alreadyOnVideo = true;
            }
          } catch {
            tvTabId = null;
          }
        }
        if (alreadyOnVideo) {
          await sendToTvTab({ type: 'yuno.directive', msg });
        } else {
          await ensureTvTab(watchUrl);
        }
      }
      break;
    }
    case 'screen.open_app': {
      await navigateToTvApp(msg.payload?.appId, msg.payload?.url);
      await sendToTvTab({ type: 'yuno.directive', msg });
      break;
    }
    case 'screen.stop': {
      pendingLoad = null;
      await ensureTvTab(IDLE_SCREEN_URL);
      await sendToTvTab({ type: 'yuno.directive', msg });
      break;
    }
    default: {
      await sendToTvTab({ type: 'yuno.directive', msg });
      break;
    }
  }
}

async function connectCoreWs() {
  if (!tvModeEnabled) return;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }

  try {
    const room = await getTvRoomId();
    const res = await fetch(
      `${CORE_HTTP_BASE}/api/screen/bootstrap?roomId=${encodeURIComponent(room)}`,
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const boot = await res.json();
    sessionId = boot.sessionId || sessionId;
    screenToken = boot.screenToken || screenToken;
    await saveState();
    void connectAbly(room);

    const socket = new WebSocket(
      `${CORE_WS_BASE}/ws/screen?token=${encodeURIComponent(boot.screenToken)}&roomId=${encodeURIComponent(room)}`,
    );
    ws = socket;

    socket.onopen = () => {
      wsConnected = true;
      reconnectAttempt = 0;
      hasRestoredCurrentConnection = false;
      void restoreBackupToServer();
      sendWs('screen.ready', {
        playerApiLoaded: true,
        viewport: { width: 1920, height: 1080 },
      });
      if (keepaliveTimer) clearInterval(keepaliveTimer);
      keepaliveTimer = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          sendWs('screen.ready', {
            playerApiLoaded: true,
            viewport: { width: 1920, height: 1080 },
          });
        }
      }, 20_000);
    };

    socket.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data));
        if (msg.sessionId) sessionId = msg.sessionId;
        if (
          msg.type === 'screen.seek' &&
          lastAblySeek &&
          Date.now() - lastAblySeek.at < 2000 &&
          Math.abs(lastAblySeek.sec - (msg.payload?.positionSec ?? -1)) < 0.5
        ) {
          return;
        }
        void handleCoreDirective(msg);
      } catch {
        // ignore invalid json
      }
    };

    socket.onclose = (ev) => {
      if (ws === socket) {
        ws = null;
        wsConnected = false;
      }
      if (keepaliveTimer) {
        clearInterval(keepaliveTimer);
        keepaliveTimer = null;
      }
      // Replaced by another active TV screen; don't fight in a reconnect loop
      if (ev.code === 4000) {
        replacedByScreen = true;
        return;
      }
      scheduleReconnect();
    };

    socket.onerror = () => {
      socket.close();
    };
  } catch {
    wsConnected = false;
    scheduleReconnect();
  }
}

function scheduleReconnect() {
  if (!tvModeEnabled) return;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  const delay = Math.min(1000 * 2 ** reconnectAttempt, 8000);
  reconnectAttempt += 1;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    void connectCoreWs();
  }, delay);
}

function disconnectCoreWs() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (keepaliveTimer) {
    clearInterval(keepaliveTimer);
    keepaliveTimer = null;
  }
  if (ws) {
    ws.close();
    ws = null;
  }
  wsConnected = false;
  if (ablyReconnectTimer) {
    clearTimeout(ablyReconnectTimer);
    ablyReconnectTimer = null;
  }
  if (ablyRefreshTimer) {
    clearTimeout(ablyRefreshTimer);
    ablyRefreshTimer = null;
  }
  if (ablyWs) {
    ablyWs.close();
    ablyWs = null;
  }
}

function scheduleAblyReconnect(room) {
  if (!tvModeEnabled || ablyDisabled) return;
  if (ablyReconnectTimer) clearTimeout(ablyReconnectTimer);
  ablyReconnectTimer = setTimeout(() => {
    ablyReconnectTimer = null;
    void connectAbly(room);
  }, 4000);
}

async function connectAbly(roomOverride) {
  if (!tvModeEnabled || ablyDisabled || !screenToken) return;
  if (
    ablyWs &&
    (ablyWs.readyState === WebSocket.OPEN || ablyWs.readyState === WebSocket.CONNECTING)
  ) {
    return;
  }
  const room = roomOverride || (await getTvRoomId());
  try {
    const headers = await screenHeaders();
    const res = await fetch(
      `${CORE_HTTP_BASE}/api/screen/realtime-token?roomId=${encodeURIComponent(room)}`,
      { headers },
    );
    if (!res.ok) {
      scheduleAblyReconnect(room);
      return;
    }
    const data = await res.json();
    if (!data?.enabled || !data?.channel || !data?.tokenRequest) {
      ablyDisabled = true;
      return;
    }

    const authRes = await fetch(
      `https://rest.ably.io/keys/${encodeURIComponent(data.tokenRequest.keyName)}/requestToken`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data.tokenRequest),
      },
    );
    if (!authRes.ok) {
      scheduleAblyReconnect(room);
      return;
    }
    const authData = await authRes.json();
    if (!authData?.token || !tvModeEnabled) return;

    const channel = data.channel;
    const socket = new WebSocket(
      `wss://realtime.ably.io/?accessToken=${encodeURIComponent(authData.token)}&format=json&v=3`,
    );
    ablyWs = socket;

    socket.onopen = () => {
      socket.send(JSON.stringify({ action: 10, channel }));
      if (ablyRefreshTimer) clearTimeout(ablyRefreshTimer);
      ablyRefreshTimer = setTimeout(() => {
        socket.close();
      }, 50 * 60_000);
    };

    socket.onmessage = (ev) => {
      try {
        const frame = JSON.parse(String(ev.data));
        if (frame.action !== 15 || !Array.isArray(frame.messages)) return;
        for (const m of frame.messages) {
          if (!m?.data) continue;
          const msg = JSON.parse(m.data);
          if (msg.type === 'screen.seek' && typeof msg.payload?.positionSec === 'number') {
            lastAblySeek = { sec: msg.payload.positionSec, at: Date.now() };
          }
          void handleCoreDirective(msg);
        }
      } catch {
        // ignore invalid json
      }
    };

    socket.onclose = () => {
      if (ablyWs === socket) ablyWs = null;
      scheduleAblyReconnect(room);
    };

    socket.onerror = () => {
      socket.close();
    };
  } catch {
    scheduleAblyReconnect(room);
  }
}

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === suppressedTabId) {
    suppressedTabId = null;
  }
  if (tabId === tvTabId) {
    tvTabId = null;
    tvModeEnabled = false;
    pendingLoad = null;
    disconnectCoreWs();
    void saveState();
  }
});

chrome.alarms.create('yuno-keepalive', { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(async () => {
  await restoreState();
  if (tvModeEnabled && !replacedByScreen && (!ws || ws.readyState !== WebSocket.OPEN)) {
    void connectCoreWs();
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== 'string') return false;

  if (message.type === 'yuno.content_hello') {
    void (async () => {
      await restoreState();
      const senderTabId = sender.tab?.id ?? null;
      if (senderTabId === null) {
        sendResponse({ active: false });
        return;
      }

      // Clean up stale tvTabId if tab no longer exists
      if (tvTabId !== null && tvTabId !== senderTabId) {
        try {
          await chrome.tabs.get(tvTabId);
        } catch {
          tvTabId = null;
          tvModeEnabled = false;
        }
      }

      if (tvModeEnabled && senderTabId === tvTabId) {
        replacedByScreen = false;
        if (!ws || ws.readyState !== WebSocket.OPEN) {
          void connectCoreWs();
        }
        const needsStateRefresh =
          !latestSession ||
          Date.now() >= (latestSession.pairing?.expiresAtMs ?? 0);
        const [session, library, qrSvg] = await Promise.all([
          needsStateRefresh ? fetchLatestScreenState() : Promise.resolve(latestSession),
          fetchScreenLibrary(),
          fetchScreenQrSvg(),
        ]);
        sendResponse({
          active: true,
          pendingLoad,
          session,
          library,
          qrSvg,
        });
        return;
      }

      // Auto-activate when opening YouTube if Core is online and no other TV tab is active
      if (
        autoAttach &&
        senderTabId !== suppressedTabId &&
        (!tvModeEnabled || tvTabId === null)
      ) {
        const health = await isCoreOnline();
        if (health) {
          tvModeEnabled = true;
          tvTabId = senderTabId;
          await saveState();
          await connectCoreWs();
          await setTvWindowFullscreen(tvTabId, true);
          const [session, library, qrSvg] = await Promise.all([
            latestSession ? Promise.resolve(latestSession) : fetchLatestScreenState(),
            fetchScreenLibrary(),
            fetchScreenQrSvg(),
          ]);
          sendResponse({
            active: true,
            pendingLoad,
            session,
            library,
            qrSvg,
          });
          return;
        }
      }

      sendResponse({ active: false });
    })();
    return true;
  }

  if (message.type === 'yuno.player_event') {
    if (tvModeEnabled && sender.tab && sender.tab.id === tvTabId) {
      if (
        message.eventType === 'screen.player_state' &&
        message.payload?.ytState === 1 &&
        pendingLoad &&
        message.payload?.videoId === pendingLoad.videoId
      ) {
        pendingLoad = null;
      }
      sendWs(message.eventType, message.payload);
    }
    return false;
  }

async function postScreenJson(pathWithQuery, bodyObj) {
  let res = await fetch(`${CORE_HTTP_BASE}${pathWithQuery}`, {
    method: 'POST',
    headers: await screenHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(bodyObj),
  });
  if (res.status === 403) {
    await ensureScreenToken(true);
    res = await fetch(`${CORE_HTTP_BASE}${pathWithQuery}`, {
      method: 'POST',
      headers: await screenHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(bodyObj),
    });
  }
  return res;
}

  if (message.type === 'yuno.tv_home_feed') {
    void (async () => {
      await restoreState();
      if (!tvModeEnabled || !sender.tab || sender.tab.id !== tvTabId || !Array.isArray(message.tracks)) {
        return;
      }
      const room = await getTvRoomId();
      await postScreenJson(
        `/api/screen/home-feed?roomId=${encodeURIComponent(room)}`,
        {
          ...(message.appId === 'youtube' || message.appId === 'ytmusic'
            ? { appId: message.appId }
            : {}),
          tracks: message.tracks.slice(0, 60),
        },
      );
    })().catch(() => {});
    return false;
  }

  if (message.type === 'yuno.tv_related_feed') {
    void (async () => {
      await restoreState();
      if (
        !tvModeEnabled ||
        !sender.tab ||
        sender.tab.id !== tvTabId ||
        typeof message.videoId !== 'string' ||
        !Array.isArray(message.tracks)
      ) {
        return;
      }
      const room = await getTvRoomId();
      await postScreenJson(
        `/api/screen/related-feed?roomId=${encodeURIComponent(room)}`,
        {
          videoId: message.videoId,
          ...(typeof message.playlistId === 'string' && message.playlistId
            ? { playlistId: message.playlistId }
            : {}),
          ...(typeof message.playlistTitle === 'string' && message.playlistTitle
            ? { playlistTitle: message.playlistTitle }
            : {}),
          ...(Array.isArray(message.playlistTracks) && message.playlistTracks.length > 0
            ? { playlistTracks: message.playlistTracks.slice(0, 60) }
            : {}),
          tracks: message.tracks.slice(0, 30),
        },
      );
    })().catch(() => {});
    return false;
  }

  if (message.type === 'yuno.tv_command') {
    void (async () => {
      try {
        await restoreState();
        replacedByScreen = false;
        if (sender.tab?.id !== undefined && tvTabId === null && tvModeEnabled) {
          tvTabId = sender.tab.id;
          await saveState();
        }
        if (message.commandType === 'cmd.open_app') {
          await navigateToTvApp(message.payload?.appId, message.payload?.url);
        }
        const room = await getTvRoomId();
        const res = await postScreenJson(
          `/api/screen/command?roomId=${encodeURIComponent(room)}`,
          {
            type: message.commandType,
            payload: message.payload || {},
          },
        );
        const data = await res.json();
        if (data?.state) latestSession = data.state;
        sendResponse(data);
      } catch {
        sendResponse({ ok: false });
      }
    })();
    return true;
  }

  if (message.type === 'yuno.sync_screen_room' && typeof message.roomId === 'string') {
    const nextRoom = message.roomId.trim();
    if (nextRoom) {
      void (async () => {
        if (sender.tab?.id !== undefined && tvTabId === null && tvModeEnabled) {
          tvTabId = sender.tab.id;
        }
        const currentRoom = await getTvRoomId();
        if (currentRoom !== nextRoom) {
          tvRoomId = nextRoom;
          screenToken = null;
          latestSession = null;
          lastPairingCode = null;
          await chrome.storage.local.set({ yuno_tv_room_id: nextRoom });
          await saveState();
          if (tvModeEnabled) {
            disconnectCoreWs();
            await connectCoreWs();
          }
        }
      })();
    }
    return false;
  }

  if (message.type === 'yuno.refresh_pairing') {
    void (async () => {
      await restoreState();
      if (message.rotate) {
        try {
          const room = await getTvRoomId();
          const res = await postScreenJson(
            `/api/screen/rotate-code?roomId=${encodeURIComponent(room)}`,
            {},
          );
          if (res.ok) {
            const data = await res.json();
            if (data?.state) latestSession = data.state;
          }
        } catch {
          // ignore
        }
      }
      const [session, qrSvg] = await Promise.all([
        message.rotate && latestSession ? Promise.resolve(latestSession) : fetchLatestScreenState(),
        fetchScreenQrSvg(),
      ]);
      if (session?.pairing?.code) {
        lastPairingCode = session.pairing.code;
      }
      sendResponse({ session, qrSvg });
    })();
    return true;
  }

  if (message.type === 'yuno.popup_status') {
    void (async () => {
      await restoreState();
      const health = await isCoreOnline();
      const stateSnap = latestSession || (health ? await fetchLatestScreenState() : null);
      sendResponse({
        tvModeEnabled,
        autoAttach,
        wsConnected,
        tvTabId,
        health,
        session: stateSnap,
      });
    })();
    return true;
  }

  if (message.type === 'yuno.set_auto_attach') {
    void (async () => {
      autoAttach = Boolean(message.enabled);
      try {
        await chrome.storage.local.set({ autoAttach });
      } catch {
        // ignore
      }
      sendResponse({ ok: true, autoAttach });
    })();
    return true;
  }

  if (message.type === 'yuno.start_tv') {
    void (async () => {
      await restoreState();
      replacedByScreen = false;
      suppressedTabId = null;
      tvModeEnabled = true;
      await ensureTvTab(IDLE_SCREEN_URL, true);
      await setTvWindowFullscreen(tvTabId, true);
      await saveState();
      await connectCoreWs();
      sendResponse({ ok: true, tvTabId });
    })();
    return true;
  }

  if (message.type === 'yuno.stop_tv') {
    void (async () => {
      const prevTabId = tvTabId;
      if (tvTabId !== null) {
        suppressedTabId = tvTabId;
      }
      tvModeEnabled = false;
      pendingLoad = null;
      disconnectCoreWs();
      await sendToTvTab({ type: 'yuno.deactivate' });
      await setTvWindowFullscreen(prevTabId, false);
      tvTabId = null;
      await saveState();
      sendResponse({ ok: true });
    })();
    return true;
  }

  return false;
});

void restoreState().then(() => {
  if (tvModeEnabled) {
    void connectCoreWs();
  }
});
