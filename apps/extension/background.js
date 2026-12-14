const CORE_HTTP_BASE = 'http://127.0.0.1:7420';
const CORE_WS_BASE = 'ws://127.0.0.1:7420';
const IDLE_SCREEN_URL = 'https://www.youtube.com/';
const LOCAL_MEDIA_SCREEN_URL = `${CORE_HTTP_BASE}/screen/?ext=1`;
const NATIVE_HOST_NAME = 'com.hanova.yuno';

function sendNativeAction(action) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendNativeMessage(NATIVE_HOST_NAME, { action }, (resp) => {
        if (chrome.runtime.lastError) {
          resolve({
            ok: false,
            error: chrome.runtime.lastError.message || 'Native host unavailable.',
          });
          return;
        }
        resolve(resp || { ok: false, error: 'Empty native host response.' });
      });
    } catch (err) {
      resolve({ ok: false, error: err?.message || 'Native messaging failed.' });
    }
  });
}

let tvModeEnabled = false;
let autoAttach = true;
let tvTabId = null;
let suppressedTabId = null;
let ws = null;
let wsConnected = false;
let reconnectAttempt = 0;
let reconnectTimer = null;
let keepaliveTimer = null;
let sessionId = 'yuno-ext';
let latestSession = null;
let pendingLoad = null;

function makeId() {
  return crypto.randomUUID();
}

async function saveState() {
  try {
    await chrome.storage.session.set({ tvModeEnabled, tvTabId });
  } catch {
    // ignore
  }
}

async function restoreState() {
  try {
    const [sessionData, localData] = await Promise.all([
      chrome.storage.session.get(['tvModeEnabled', 'tvTabId']),
      chrome.storage.local.get(['autoAttach']),
    ]);
    tvModeEnabled = Boolean(sessionData.tvModeEnabled);
    tvTabId = typeof sessionData.tvTabId === 'number' ? sessionData.tvTabId : null;
    if (typeof localData.autoAttach === 'boolean') {
      autoAttach = localData.autoAttach;
    } else {
      autoAttach = true;
    }
  } catch {
    // ignore
  }
}

async function isCoreOnline() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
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
    const res = await fetch(`${CORE_HTTP_BASE}/api/screen/state`);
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
    const res = await fetch(`${CORE_HTTP_BASE}/api/screen/library`);
    if (res.ok) return await res.json();
  } catch {
    // ignore
  }
  return { history: [], favorites: [], channels: [] };
}

async function fetchScreenQrSvg() {
  try {
    const res = await fetch(`${CORE_HTTP_BASE}/api/screen/qr`);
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

async function ensureTvTab(targetUrl, focusTab = false) {
  if (tvTabId !== null) {
    try {
      const existing = await chrome.tabs.get(tvTabId);
      if (existing && existing.id !== undefined) {
        const updateProps = {};
        if (targetUrl && existing.url !== targetUrl) {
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

  const created = await chrome.tabs.create({
    url: targetUrl || IDLE_SCREEN_URL,
    active: true,
  });
  tvTabId = created.id ?? null;
  await saveState();
  return tvTabId;
}

async function sendToTvTab(message) {
  if (tvTabId === null) return;
  try {
    await chrome.tabs.sendMessage(tvTabId, message);
  } catch {
    // content script may still be loading after navigation
  }
}

async function handleCoreDirective(msg) {
  switch (msg.type) {
    case 'screen.state_sync': {
      latestSession = msg.payload.state;
      await sendToTvTab({ type: 'yuno.directive', msg });
      break;
    }
    case 'screen.load': {
      pendingLoad = msg.payload;
      if (msg.payload.source === 'local') {
        await ensureTvTab(LOCAL_MEDIA_SCREEN_URL);
        await sendToTvTab({ type: 'yuno.directive', msg });
      } else {
        const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(
          msg.payload.videoId,
        )}`;
        let alreadyOnVideo = false;
        if (tvTabId !== null) {
          try {
            const tab = await chrome.tabs.get(tvTabId);
            if (tab.url && tab.url.includes(`v=${msg.payload.videoId}`)) {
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
    const res = await fetch(`${CORE_HTTP_BASE}/api/screen/bootstrap`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const boot = await res.json();
    sessionId = boot.sessionId || sessionId;

    const socket = new WebSocket(
      `${CORE_WS_BASE}/ws/screen?token=${encodeURIComponent(boot.screenToken)}`,
    );
    ws = socket;

    socket.onopen = () => {
      wsConnected = true;
      reconnectAttempt = 0;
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
        void handleCoreDirective(msg);
      } catch {
        // ignore invalid json
      }
    };

    socket.onclose = () => {
      if (ws === socket) {
        ws = null;
        wsConnected = false;
      }
      if (keepaliveTimer) {
        clearInterval(keepaliveTimer);
        keepaliveTimer = null;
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
  if (tvModeEnabled && (!ws || ws.readyState !== WebSocket.OPEN)) {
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

  if (message.type === 'yuno.tv_home_feed') {
    if (tvModeEnabled && sender.tab && sender.tab.id === tvTabId && Array.isArray(message.tracks)) {
      void fetch(`${CORE_HTTP_BASE}/api/screen/home-feed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tracks: message.tracks.slice(0, 32) }),
      }).catch(() => {});
    }
    return false;
  }

  if (message.type === 'yuno.tv_command') {
    void (async () => {
      try {
        const res = await fetch(`${CORE_HTTP_BASE}/api/screen/command`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: message.commandType,
            payload: message.payload || {},
          }),
        });
        const data = await res.json();
        if (data?.state) latestSession = data.state;
        sendResponse(data);
      } catch {
        sendResponse({ ok: false });
      }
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

  if (message.type === 'yuno.start_core') {
    void (async () => {
      const res = await sendNativeAction('start');
      if (res?.ok) {
        await connectCoreWs();
      }
      sendResponse(res);
    })();
    return true;
  }

  if (message.type === 'yuno.stop_core') {
    void (async () => {
      tvModeEnabled = false;
      pendingLoad = null;
      disconnectCoreWs();
      await sendToTvTab({ type: 'yuno.deactivate' });
      tvTabId = null;
      await saveState();
      const res = await sendNativeAction('stop');
      sendResponse(res);
    })();
    return true;
  }

  if (message.type === 'yuno.start_tv') {
    void (async () => {
      const online = await isCoreOnline();
      if (!online) {
        const started = await sendNativeAction('start');
        if (!started?.ok) {
          sendResponse({
            ok: false,
            error:
              started?.error ||
              'Could not start YUNO Server. Run "npm install" once in the project folder.',
          });
          return;
        }
      }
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
