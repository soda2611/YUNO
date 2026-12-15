import { randomUUID } from 'node:crypto';
import type { IncomingMessage, Server as HttpServer } from 'node:http';
import type { Duplex } from 'node:stream';
import {
  type CoreToMobileMessage,
  type CoreToScreenMessage,
  type LibrarySnapshot,
  MobileCommandSchema,
  ScreenToCoreMessageSchema,
} from '@yuno/protocol';
import { WebSocket, WebSocketServer } from 'ws';
import type { PairingService } from '../pairing/pairingService.js';
import type { LibraryStore } from '../state/libraryStore.js';
import type { PlaybackEngine, TransitionEffects } from '../state/playbackMachine.js';
import type { SessionStore } from '../state/sessionStore.js';
import type { SleepInhibitor } from '../system/inhibitor.js';

interface TrackedSocket extends WebSocket {
  isAlive?: boolean;
  deviceId?: string;
  role?: 'mobile' | 'screen';
}

interface CachedAck {
  ok: boolean;
  stateVersion: number;
  error?: { code: string; message: string };
}

const MAX_DEDUP_ENTRIES = 500;
const SCREEN_GRACE_MS = 3000;

export class WsHub {
  private wss: WebSocketServer;
  private mobileSockets = new Set<TrackedSocket>();
  private screenSocket: TrackedSocket | null = null;
  private commandCache = new Map<string, CachedAck>();

  private loadTimeoutTimer: NodeJS.Timeout | null = null;
  private autoSkipTimer: NodeJS.Timeout | null = null;
  private autoRecoverTimer: NodeJS.Timeout | null = null;
  private sleepTimer: NodeJS.Timeout | null = null;
  private sleepFadeTimer: NodeJS.Timeout | null = null;
  private screenGraceTimer: NodeJS.Timeout | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private persistTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly options: {
      engine: PlaybackEngine;
      pairing: PairingService;
      store: SessionStore;
      inhibitor: SleepInhibitor;
      library?: LibraryStore;
      allowRemoteScreen?: boolean;
    },
  ) {
    this.wss = new WebSocketServer({ noServer: true });
    this.heartbeatTimer = setInterval(() => this.runHeartbeat(), 10_000);
  }

  public attach(server: HttpServer): void {
    server.on('upgrade', (req, socket, head) => {
      this.handleUpgrade(req, socket, head);
    });
  }

  public persistNow(): Promise<void> {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    const state = this.options.engine.getState();
    return this.options.store.save({
      sessionId: state.sessionId,
      session: this.options.engine.getPersistenceSnapshot(),
      pairedDevices: this.options.pairing.exportStoredDevices(),
    });
  }

  public disconnectMobileDevice(deviceId: string): void {
    for (const ws of this.mobileSockets) {
      if (ws.deviceId === deviceId) {
        this.mobileSockets.delete(ws);
        try {
          ws.close(1000, 'Device unpaired');
        } catch {
          // ignore
        }
      }
    }
  }

  public broadcastFeedUpdate(payload: {
    kind: 'home' | 'related';
    appId?: string;
    videoId?: string;
    playlistId?: string;
    playlistTitle?: string;
    playlistTracks?: unknown[];
    tracks: unknown[];
  }): void {
    const json = JSON.stringify({
      v: 1,
      type: 'feed.updated',
      timestampMs: Date.now(),
      payload,
    });
    for (const ws of this.mobileSockets) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(json);
      }
    }
  }

  public broadcastLibraryUpdate(snapshot: LibrarySnapshot): void {
    const sessionId = this.options.engine.getState().sessionId;
    const msg = {
      v: 1 as const,
      type: 'library.updated' as const,
      messageId: randomUUID(),
      sessionId,
      timestampMs: Date.now(),
      payload: { library: snapshot },
    };
    const json = JSON.stringify(msg);
    for (const ws of this.mobileSockets) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(json);
      }
    }
    if (this.screenSocket && this.screenSocket.readyState === WebSocket.OPEN) {
      this.screenSocket.send(json);
    }
  }

  public broadcastState(): void {
    const freshPairing = this.options.pairing.getPairingInfo();
    const currentPairing = this.options.engine.getState().pairing;
    if (
      freshPairing.code !== currentPairing.code ||
      freshPairing.expiresAtMs !== currentPairing.expiresAtMs
    ) {
      this.options.engine.updatePairing(freshPairing);
    }
    const state = this.options.engine.getState();
    this.options.inhibitor.syncPlaybackActive(state.playback.status === 'PLAYING');

    const mobileMsg: CoreToMobileMessage = {
      v: 1,
      type: 'session.snapshot',
      messageId: randomUUID(),
      sessionId: state.sessionId,
      timestampMs: Date.now(),
      payload: { state },
    };
    const mobileJson = JSON.stringify(mobileMsg);
    for (const ws of this.mobileSockets) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(mobileJson);
      }
    }

    if (this.screenSocket && this.screenSocket.readyState === WebSocket.OPEN) {
      const screenMsg: CoreToScreenMessage = {
        v: 1,
        type: 'screen.state_sync',
        messageId: randomUUID(),
        sessionId: state.sessionId,
        timestampMs: Date.now(),
        payload: { state },
      };
      this.screenSocket.send(JSON.stringify(screenMsg));
    }
  }

  public async close(): Promise<void> {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.clearPlaybackTimers();
    this.clearSleepTimers();
    if (this.screenGraceTimer) clearTimeout(this.screenGraceTimer);
    await this.persistNow();

    for (const ws of this.mobileSockets) {
      ws.terminate();
    }
    this.mobileSockets.clear();
    this.screenSocket?.terminate();
    this.screenSocket = null;
    await new Promise<void>((resolve) => this.wss.close(() => resolve()));
  }

  public handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const token = url.searchParams.get('token');

    if (url.pathname === '/ws/mobile') {
      const device = this.options.pairing.authenticateMobileToken(token);
      if (!device) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.onMobileConnected(ws as TrackedSocket, device.deviceId);
      });
      return;
    }

    if (url.pathname === '/ws/screen') {
      const remote = req.socket.remoteAddress ?? '';
      const isLoopback =
        remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
      if (
        (!isLoopback && !this.options.allowRemoteScreen) ||
        !this.options.pairing.verifyScreenToken(token)
      ) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.onScreenConnected(ws as TrackedSocket);
      });
      return;
    }

    socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
    socket.destroy();
  }

  private onMobileConnected(ws: TrackedSocket, deviceId: string): void {
    ws.isAlive = true;
    ws.deviceId = deviceId;
    ws.role = 'mobile';
    this.mobileSockets.add(ws);

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    this.options.pairing.markDeviceOnline(deviceId, true);
    this.options.engine.setDevices(this.options.pairing.getConnectedDevicesList());
    this.broadcastState();

    ws.on('message', (raw) => {
      this.handleMobileMessage(ws, deviceId, raw.toString('utf8'));
    });

    ws.on('close', () => {
      this.mobileSockets.delete(ws);
      const stillOnline = Array.from(this.mobileSockets).some(
        (s) => s.deviceId === deviceId,
      );
      if (!stillOnline) {
        this.options.pairing.markDeviceOnline(deviceId, false);
        this.options.engine.setDevices(this.options.pairing.getConnectedDevicesList());
        this.broadcastState();
      }
    });
  }

  private onScreenConnected(ws: TrackedSocket): void {
    if (this.screenGraceTimer) {
      clearTimeout(this.screenGraceTimer);
      this.screenGraceTimer = null;
    }

    if (this.screenSocket && this.screenSocket !== ws) {
      const oldSocket = this.screenSocket;
      this.screenSocket = null;
      try {
        oldSocket.close(4000, 'Replaced by another TV screen');
      } catch {
        oldSocket.terminate();
      }
    }

    ws.isAlive = true;
    ws.role = 'screen';
    this.screenSocket = ws;

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    const effects = this.options.engine.onScreenConnected();
    this.applyEffects(effects);

    ws.on('message', (raw) => {
      this.handleScreenMessage(raw.toString('utf8'));
    });

    ws.on('close', () => {
      if (this.screenSocket !== ws) return;
      this.screenSocket = null;

      this.screenGraceTimer = setTimeout(() => {
        this.screenGraceTimer = null;
        if (!this.screenSocket) {
          const disconnectEffects = this.options.engine.onScreenDisconnected();
          this.applyEffects(disconnectEffects);
        }
      }, SCREEN_GRACE_MS);
    });
  }

  private handleMobileMessage(
    ws: TrackedSocket,
    deviceId: string,
    raw: string,
  ): void {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw);
    } catch {
      return;
    }

    const parsed = MobileCommandSchema.safeParse(parsedJson);
    if (!parsed.success) {
      return;
    }

    const cmd = parsed.data;
    const cached = this.commandCache.get(cmd.commandId);
    if (cached) {
      this.sendAck(ws, cmd.commandId, cached);
      return;
    }

    const result = this.options.engine.handleMobileCommand(cmd, deviceId);
    const ack: CachedAck = {
      ok: result.ok,
      stateVersion: this.options.engine.getState().stateVersion,
      error: result.error,
    };

    if (this.commandCache.size >= MAX_DEDUP_ENTRIES) {
      const oldest = this.commandCache.keys().next().value;
      if (oldest !== undefined) this.commandCache.delete(oldest);
    }
    this.commandCache.set(cmd.commandId, ack);

    this.sendAck(ws, cmd.commandId, ack);
    this.applyEffects(result.effects);
  }

  private handleScreenMessage(raw: string): void {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw);
    } catch {
      return;
    }

    const parsed = ScreenToCoreMessageSchema.safeParse(parsedJson);
    if (!parsed.success) return;

    const msg = parsed.data;
    switch (msg.type) {
      case 'screen.ready':
        this.broadcastState();
        break;
      case 'screen.player_state': {
        const effects = this.options.engine.onScreenPlayerState(msg.payload);
        this.applyEffects(effects);
        break;
      }
      case 'screen.telemetry': {
        const effects = this.options.engine.onScreenTelemetry(msg.payload);
        this.applyEffects(effects);
        break;
      }
      case 'screen.player_error': {
        const effects = this.options.engine.onScreenPlayerError(msg.payload);
        this.applyEffects(effects);
        break;
      }
    }
  }

  public applyExternalEffects(effects: TransitionEffects): void {
    this.applyEffects(effects);
  }

  private applyEffects(effects: TransitionEffects): void {
    if (effects.cancelPendingTimers) {
      this.clearPlaybackTimers();
    }

    const sessionId = this.options.engine.getState().sessionId;

    if (this.screenSocket && this.screenSocket.readyState === WebSocket.OPEN) {
      for (const directive of effects.directives) {
        const cmdId =
          'commandId' in directive && directive.commandId
            ? { commandId: directive.commandId }
            : {};
        const msg: CoreToScreenMessage = {
          v: 1,
          type: directive.type,
          messageId: randomUUID(),
          ...cmdId,
          sessionId,
          timestampMs: Date.now(),
          payload: directive.payload as never,
        } as CoreToScreenMessage;
        this.screenSocket.send(JSON.stringify(msg));
      }
    }

    for (const toast of effects.toasts) {
      const toastMsg: CoreToMobileMessage = {
        v: 1,
        type: 'session.toast',
        messageId: randomUUID(),
        sessionId,
        timestampMs: Date.now(),
        payload: toast,
      };
      const json = JSON.stringify(toastMsg);
      for (const ws of this.mobileSockets) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(json);
        }
      }
    }

    if (effects.startedTrack && this.options.library) {
      const updatedLib = this.options.library.recordHistory(effects.startedTrack);
      this.broadcastLibraryUpdate(updatedLib);
    }

    if (effects.broadcastState) {
      this.broadcastState();
    }

    if (effects.persist) {
      this.schedulePersist();
    }

    if (effects.scheduleLoadTimeoutMs) {
      this.loadTimeoutTimer = setTimeout(() => {
        this.loadTimeoutTimer = null;
        this.applyEffects(this.options.engine.onLoadTimeout());
      }, effects.scheduleLoadTimeoutMs);
    }

    if (effects.scheduleAutoSkipMs) {
      this.autoSkipTimer = setTimeout(() => {
        this.autoSkipTimer = null;
        this.applyEffects(this.options.engine.onAutoSkipTimer());
      }, effects.scheduleAutoSkipMs);
    }

    if (effects.scheduleAutoRecoverMs) {
      this.autoRecoverTimer = setTimeout(() => {
        this.autoRecoverTimer = null;
        this.applyEffects(this.options.engine.onAutoRecoverTimer());
      }, effects.scheduleAutoRecoverMs);
    }

    if (effects.scheduleSleepTimerMs !== undefined) {
      this.clearSleepTimers();
      const totalMs = effects.scheduleSleepTimerMs;
      if (totalMs && totalMs > 0) {
        if (totalMs > 12_000) {
          this.sleepFadeTimer = setTimeout(() => {
            this.sleepFadeTimer = null;
            this.runSleepVolumeFade();
          }, totalMs - 10_000);
        }
        this.sleepTimer = setTimeout(() => {
          this.sleepTimer = null;
          this.applyEffects(this.options.engine.onSleepTimerExpired());
        }, totalMs);
      }
    }
  }

  private runSleepVolumeFade(): void {
    const state = this.options.engine.getState();
    if (!this.screenSocket || this.screenSocket.readyState !== WebSocket.OPEN) return;
    if (state.playback.muted || state.playback.volume <= 0) return;

    const startVol = state.playback.volume;
    const steps = [0.75, 0.5, 0.25, 0.1];
    steps.forEach((factor, idx) => {
      setTimeout(() => {
        const cur = this.options.engine.getState();
        if (
          cur.playback.sleepTimerMode !== 'duration' ||
          !this.screenSocket ||
          this.screenSocket.readyState !== WebSocket.OPEN
        ) {
          return;
        }
        const msg: CoreToScreenMessage = {
          v: 1,
          type: 'screen.set_volume',
          messageId: randomUUID(),
          sessionId: cur.sessionId,
          timestampMs: Date.now(),
          payload: {
            volume: Math.max(0, Math.round(startVol * factor)),
            muted: false,
          },
        };
        this.screenSocket.send(JSON.stringify(msg));
      }, idx * 2500);
    });
  }

  private clearSleepTimers(): void {
    if (this.sleepFadeTimer) {
      clearTimeout(this.sleepFadeTimer);
      this.sleepFadeTimer = null;
    }
    if (this.sleepTimer) {
      clearTimeout(this.sleepTimer);
      this.sleepTimer = null;
    }
  }

  private sendAck(ws: TrackedSocket, commandId: string, ack: CachedAck): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    const msg: CoreToMobileMessage = {
      v: 1,
      type: 'cmd.ack',
      messageId: randomUUID(),
      sessionId: this.options.engine.getState().sessionId,
      timestampMs: Date.now(),
      payload: {
        commandId,
        ok: ack.ok,
        stateVersion: ack.stateVersion,
        error: ack.error,
      },
    };
    ws.send(JSON.stringify(msg));
  }

  private schedulePersist(): void {
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.persistNow();
    }, 1000);
  }

  private clearPlaybackTimers(): void {
    if (this.loadTimeoutTimer) {
      clearTimeout(this.loadTimeoutTimer);
      this.loadTimeoutTimer = null;
    }
    if (this.autoSkipTimer) {
      clearTimeout(this.autoSkipTimer);
      this.autoSkipTimer = null;
    }
    if (this.autoRecoverTimer) {
      clearTimeout(this.autoRecoverTimer);
      this.autoRecoverTimer = null;
    }
  }

  private runHeartbeat(): void {
    const checkSocket = (ws: TrackedSocket) => {
      if (ws.isAlive === false) {
        ws.terminate();
        return;
      }
      ws.isAlive = false;
      ws.ping();
    };

    for (const ws of this.mobileSockets) {
      checkSocket(ws);
    }
    if (this.screenSocket) {
      checkSocket(this.screenSocket);
    }
  }
}
