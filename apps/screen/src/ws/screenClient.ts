import type {
  CoreToScreenMessage,
  LibrarySnapshot,
  PersistedSessionSeed,
  ScreenToCoreMessage,
  SessionState,
  StoredPairedDevice,
} from '@yuno/protocol';
import {
  getScreenRoomId,
  isLibraryEmpty,
  loadCachedPairedDevices,
  loadCachedScreenLibrary,
  loadCachedScreenSession,
  saveCachedPairedDevices,
  saveCachedScreenLibrary,
  saveCachedScreenSession,
} from '../store/localStorage';
import { generateId } from '../utils/id';

export interface ScreenClientHandlers {
  onOpen: () => void;
  onClose: () => void;
  onMessage: (msg: CoreToScreenMessage) => void;
}

export class ScreenWsClient {
  private ws: WebSocket | null = null;
  private closedByCaller = false;
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private keepaliveTimer: number | null = null;
  private sessionId = 'screen-bootstrap';
  private screenToken: string | null = null;
  private roomId: string | null = null;
  private hasRestoredCurrentConnection = false;
  private lastDevicesSig = '';
  private lastSessionSaveAt = 0;
  private ablyWs: WebSocket | null = null;
  private ablyDisabled = false;
  private ablyReconnectTimer: number | null = null;
  private ablyRefreshTimer: number | null = null;
  private lastAblySeek: { sec: number; at: number } | null = null;
  private seenCommandIds: string[] = [];

  private markCommandSeen(commandId: unknown): boolean {
    if (typeof commandId !== 'string' || !commandId) return false;
    if (this.seenCommandIds.includes(commandId)) return true;
    this.seenCommandIds.push(commandId);
    if (this.seenCommandIds.length > 64) {
      this.seenCommandIds.shift();
    }
    return false;
  }

  constructor(private readonly handlers: ScreenClientHandlers) {
    this.roomId = getScreenRoomId();
  }

  public start(): void {
    this.closedByCaller = false;
    window.addEventListener('focus', this.handleWindowFocus);
    void this.connect();
  }

  public stop(): void {
    this.closedByCaller = true;
    window.removeEventListener('focus', this.handleWindowFocus);
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.keepaliveTimer !== null) {
      window.clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }
    if (this.ablyReconnectTimer !== null) {
      window.clearTimeout(this.ablyReconnectTimer);
      this.ablyReconnectTimer = null;
    }
    if (this.ablyRefreshTimer !== null) {
      window.clearTimeout(this.ablyRefreshTimer);
      this.ablyRefreshTimer = null;
    }
    this.ws?.close();
    this.ws = null;
    this.ablyWs?.close();
    this.ablyWs = null;
  }

  private handleWindowFocus = (): void => {
    if (this.closedByCaller) return;
    if (!this.ws || this.ws.readyState === WebSocket.CLOSED) {
      this.reconnectAttempt = 0;
      void this.connect();
    }
  };

  public send(
    type: ScreenToCoreMessage['type'],
    payload: ScreenToCoreMessage['payload'],
  ): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const msg = {
      v: 1,
      type,
      messageId: generateId(),
      sessionId: this.sessionId,
      timestampMs: Date.now(),
      payload,
    };
    this.ws.send(JSON.stringify(msg));
  }

  private screenHeaders(extra: Record<string, string> = {}): Record<string, string> {
    return {
      ...(this.roomId ? { 'x-yuno-room': this.roomId } : {}),
      ...(this.screenToken ? { 'x-yuno-screen-token': this.screenToken } : {}),
      ...extra,
    };
  }

  private roomQuery(prefix = '?'): string {
    return this.roomId ? `${prefix}roomId=${encodeURIComponent(this.roomId)}` : '';
  }

  public async fetchQrSvg(): Promise<string> {
    try {
      const q = this.roomId
        ? `?roomId=${encodeURIComponent(this.roomId)}&ts=${Date.now()}`
        : `?ts=${Date.now()}`;
      const res = await fetch(`/api/screen/qr${q}`, { cache: 'no-store' });
      if (res.ok) return await res.text();
    } catch {
      // ignore
    }
    return '';
  }

  public async rotatePairingCode(): Promise<SessionState | null> {
    try {
      const res = await fetch(`/api/screen/rotate-code${this.roomQuery()}`, {
        method: 'POST',
        headers: this.screenHeaders({ 'Content-Type': 'application/json' }),
        body: '{}',
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { state?: SessionState };
      if (data.state) {
        saveCachedScreenSession(data.state);
        return data.state;
      }
    } catch {
      // ignore
    }
    return null;
  }

  public async refreshState(): Promise<SessionState | null> {
    try {
      const res = await fetch(`/api/screen/state${this.roomQuery()}`, {
        headers: this.screenHeaders(),
        cache: 'no-store',
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { state?: SessionState };
      if (data.state) {
        saveCachedScreenSession(data.state);
        return data.state;
      }
    } catch {
      // ignore
    }
    return null;
  }

  private async pullServerBackup(): Promise<void> {
    try {
      const res = await fetch(`/api/screen/backup${this.roomQuery()}`, {
        headers: this.screenHeaders(),
      });
      if (!res.ok) return;
      const backup = (await res.json()) as {
        library?: LibrarySnapshot;
        pairedDevices?: StoredPairedDevice[];
      };
      if (Array.isArray(backup.pairedDevices)) {
        saveCachedPairedDevices(backup.pairedDevices);
      }
      if (backup.library && !isLibraryEmpty(backup.library)) {
        saveCachedScreenLibrary(backup.library);
      }
    } catch {
      // ignore transient errors
    }
  }

  private async restoreBackupToServer(): Promise<void> {
    const cachedSession = loadCachedScreenSession();
    const cachedLibrary = loadCachedScreenLibrary();
    const cachedDevices = loadCachedPairedDevices();

    const seed: PersistedSessionSeed | undefined =
      cachedSession?.seed &&
      (cachedSession.seed.currentItem || cachedSession.seed.queue.length > 0)
        ? cachedSession.seed
        : undefined;
    const hasLib = !isLibraryEmpty(cachedLibrary);
    const hasDevices = cachedDevices.length > 0;

    if (!seed && !hasLib && !hasDevices) {
      this.hasRestoredCurrentConnection = true;
      void this.pullServerBackup();
      return;
    }

    try {
      const res = await fetch(`/api/screen/restore${this.roomQuery()}`, {
        method: 'POST',
        headers: this.screenHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          ...(seed ? { session: seed } : {}),
          ...(hasLib ? { library: cachedLibrary } : {}),
          ...(hasDevices ? { pairedDevices: cachedDevices } : {}),
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          state?: SessionState;
          library?: LibrarySnapshot;
        };
        if (data.state) {
          saveCachedScreenSession(data.state);
        }
        if (data.library && !isLibraryEmpty(data.library)) {
          saveCachedScreenLibrary(data.library);
        }
        this.hasRestoredCurrentConnection = true;
        void this.pullServerBackup();
      }
    } catch {
      // ignore transient errors; keep local backup intact
    }
  }

  private async connect(): Promise<void> {
    if (this.closedByCaller) return;

    try {
      const res = await fetch(`/api/screen/bootstrap${this.roomQuery()}`);
      if (!res.ok) {
        throw new Error(`Bootstrap HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        roomId?: string;
        screenToken: string;
        sessionId: string;
      };
      this.sessionId = data.sessionId;
      this.screenToken = data.screenToken;
      void this.connectAbly();

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws/screen?token=${encodeURIComponent(data.screenToken)}${this.roomQuery('&')}`;
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        this.reconnectAttempt = 0;
        this.hasRestoredCurrentConnection = false;
        void this.restoreBackupToServer();
        this.handlers.onOpen();
        if (this.keepaliveTimer !== null) {
          window.clearInterval(this.keepaliveTimer);
        }
        this.keepaliveTimer = window.setInterval(() => {
          if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.send('screen.ready', {
              playerApiLoaded: true,
              viewport: {
                width: window.innerWidth,
                height: window.innerHeight,
              },
            });
          }
        }, 20_000);
      };

      ws.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(String(ev.data)) as CoreToScreenMessage & {
            commandId?: string;
          };
          if (this.markCommandSeen(parsed.commandId)) {
            return;
          }
          if (parsed.sessionId) {
            this.sessionId = parsed.sessionId;
          }
          if (parsed.type === 'screen.state_sync') {
            const now = Date.now();
            const state = parsed.payload.state;
            if (now - this.lastSessionSaveAt >= 1500) {
              this.lastSessionSaveAt = now;
              saveCachedScreenSession(state);
            }
            const devicesSig = state.connectedDevices
              .map((d) => d.deviceId)
              .sort()
              .join(',');
            if (
              this.hasRestoredCurrentConnection &&
              devicesSig !== this.lastDevicesSig
            ) {
              this.lastDevicesSig = devicesSig;
              void this.pullServerBackup();
            }
          } else if (parsed.type === 'library.updated') {
            saveCachedScreenLibrary(parsed.payload.library);
          } else if (
            parsed.type === 'screen.seek' &&
            this.lastAblySeek &&
            Date.now() - this.lastAblySeek.at < 2000 &&
            Math.abs(this.lastAblySeek.sec - parsed.payload.positionSec) < 0.5
          ) {
            return;
          }
          this.handlers.onMessage(parsed);
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = (ev) => {
        if (this.ws === ws) this.ws = null;
        if (this.keepaliveTimer !== null) {
          window.clearInterval(this.keepaliveTimer);
          this.keepaliveTimer = null;
        }
        this.handlers.onClose();
        // Code 4000 = replaced by another active TV screen; wait until this tab is focused again
        if (ev.code === 4000) {
          return;
        }
        this.scheduleReconnect();
      };

      ws.onerror = () => {
        ws.close();
      };
    } catch {
      this.handlers.onClose();
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.closedByCaller) return;
    const delayMs = Math.min(1000 * 2 ** this.reconnectAttempt, 8000);
    this.reconnectAttempt += 1;
    this.reconnectTimer = window.setTimeout(() => {
      void this.connect();
    }, delayMs);
  }

  private async connectAbly(): Promise<void> {
    if (this.closedByCaller || this.ablyDisabled || !this.screenToken) return;
    if (
      this.ablyWs &&
      (this.ablyWs.readyState === WebSocket.OPEN ||
        this.ablyWs.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    try {
      const res = await fetch(`/api/screen/realtime-token${this.roomQuery()}`, {
        headers: this.screenHeaders(),
      });
      if (!res.ok) {
        this.scheduleAblyReconnect();
        return;
      }
      const data = (await res.json()) as {
        enabled?: boolean;
        channel?: string;
        tokenRequest?: {
          keyName: string;
          ttl: number;
          timestamp: number;
          capability: string;
          nonce: string;
          mac: string;
        };
      };
      if (!data.enabled || !data.channel || !data.tokenRequest) {
        this.ablyDisabled = true;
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
        this.scheduleAblyReconnect();
        return;
      }
      const authData = (await authRes.json()) as { token?: string };
      if (!authData.token || this.closedByCaller) return;

      const channel = data.channel;
      const ws = new WebSocket(
        `wss://realtime.ably.io/?accessToken=${encodeURIComponent(authData.token)}&format=json&v=3`,
      );
      this.ablyWs = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ action: 10, channel }));
        if (this.ablyRefreshTimer !== null) {
          window.clearTimeout(this.ablyRefreshTimer);
        }
        this.ablyRefreshTimer = window.setTimeout(() => {
          ws.close();
        }, 50 * 60_000);
      };

      ws.onmessage = (ev) => {
        try {
          const frame = JSON.parse(String(ev.data)) as {
            action?: number;
            messages?: Array<{ data?: string }>;
          };
          if (frame.action !== 15 || !Array.isArray(frame.messages)) return;
          for (const m of frame.messages) {
            if (!m?.data) continue;
            const msg = JSON.parse(m.data) as CoreToScreenMessage & {
              commandId?: string;
            };
            if (this.markCommandSeen(msg.commandId)) continue;
            if (msg.type === 'screen.seek') {
              this.lastAblySeek = {
                sec: msg.payload.positionSec,
                at: Date.now(),
              };
            }
            this.handlers.onMessage(msg);
          }
        } catch {
          // ignore
        }
      };

      ws.onclose = () => {
        if (this.ablyWs === ws) this.ablyWs = null;
        this.scheduleAblyReconnect();
      };

      ws.onerror = () => {
        ws.close();
      };
    } catch {
      this.scheduleAblyReconnect();
    }
  }

  private scheduleAblyReconnect(): void {
    if (this.closedByCaller || this.ablyDisabled) return;
    if (this.ablyReconnectTimer !== null) {
      window.clearTimeout(this.ablyReconnectTimer);
    }
    this.ablyReconnectTimer = window.setTimeout(() => {
      void this.connectAbly();
    }, 4000);
  }
}
