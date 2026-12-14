import type {
  CoreToMobileMessage,
  MobileCommand,
  MobileCommandType,
} from '@yuno/protocol';
import { generateId } from '../utils/id';

type CommandPayloadMap = {
  [K in MobileCommand as K['type']]: K['payload'];
};

export interface MobileWsHandlers {
  onOpen: () => void;
  onClose: () => void;
  onUnauthorized: () => void;
  onMessage: (msg: CoreToMobileMessage) => void;
}

export class MobileWsClient {
  private ws: WebSocket | null = null;
  private token: string;
  private serverUrl: string;
  private closedByCaller = false;
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private sessionId: string | undefined;
  private lastActivityMs = Date.now();
  private pendingMessages: string[] = [];

  constructor(
    token: string,
    private readonly handlers: MobileWsHandlers,
    serverUrl = '',
  ) {
    this.token = token;
    this.serverUrl = serverUrl;
  }

  public start(): void {
    this.closedByCaller = false;
    window.addEventListener('online', this.handleWake);
    window.addEventListener('pageshow', this.handleWake);
    this.connect();
  }

  public stop(): void {
    this.closedByCaller = true;
    window.removeEventListener('online', this.handleWake);
    window.removeEventListener('pageshow', this.handleWake);
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.pendingMessages = [];
    this.ws?.close();
    this.ws = null;
  }

  private handleWake = (): void => {
    this.reconnectNow(true);
  };

  public reconnectNow(forceIfStale = false): void {
    if (this.closedByCaller) return;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.reconnectAttempt = 0;

    const state = this.ws?.readyState;
    if (state === WebSocket.OPEN) {
      if (forceIfStale && Date.now() - this.lastActivityMs > 12_000) {
        try {
          this.ws?.close();
        } catch {
          // ignore
        }
        this.ws = null;
        this.connect();
      }
      return;
    }
    if (state === WebSocket.CONNECTING) {
      return;
    }
    this.connect();
  }

  public sendCommand<T extends MobileCommandType>(
    type: T,
    payload: CommandPayloadMap[T],
    baseVersion?: number,
  ): string | null {
    const commandId = generateId();
    const json = JSON.stringify({
      v: 1,
      type,
      messageId: generateId(),
      commandId,
      sessionId: this.sessionId,
      timestampMs: Date.now(),
      baseVersion,
      payload,
    });
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      if (this.pendingMessages.length < 8) {
        this.pendingMessages.push(json);
      }
      this.reconnectNow(false);
      return commandId;
    }
    this.ws.send(json);
    return commandId;
  }

  private connect(): void {
    if (this.closedByCaller) return;

    let wsUrl: string;
    if (this.serverUrl) {
      const target = new URL(this.serverUrl);
      const proto = target.protocol === 'https:' ? 'wss:' : 'ws:';
      wsUrl = `${proto}//${target.host}/ws/mobile?token=${encodeURIComponent(this.token)}`;
    } else {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      wsUrl = `${proto}//${window.location.host}/ws/mobile?token=${encodeURIComponent(this.token)}`;
    }
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    ws.onopen = () => {
      this.reconnectAttempt = 0;
      this.lastActivityMs = Date.now();
      this.handlers.onOpen();
      if (this.pendingMessages.length > 0) {
        const queued = this.pendingMessages.splice(0, this.pendingMessages.length);
        for (const msg of queued) {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(msg);
          }
        }
      }
    };

    ws.onmessage = (ev) => {
      this.lastActivityMs = Date.now();
      try {
        const msg = JSON.parse(String(ev.data)) as CoreToMobileMessage;
        if (msg.sessionId) this.sessionId = msg.sessionId;
        this.handlers.onMessage(msg);
      } catch {
        // ignore invalid json
      }
    };

    ws.onclose = (ev) => {
      if (this.ws === ws) this.ws = null;
      this.handlers.onClose();
      if (ev.code === 1008 || ev.code === 4001) {
        this.handlers.onUnauthorized();
        return;
      }
      this.scheduleReconnect();
    };

    ws.onerror = () => {
      ws.close();
    };
  }

  private scheduleReconnect(): void {
    if (this.closedByCaller) return;
    const base = Math.min(500 * 2 ** this.reconnectAttempt, 8000);
    const jitter = Math.floor(Math.random() * 250);
    this.reconnectAttempt += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.connect();
    }, base + jitter);
  }
}
