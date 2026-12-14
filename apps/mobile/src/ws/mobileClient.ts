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
    this.connect();
  }

  public stop(): void {
    this.closedByCaller = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
    this.ws = null;
  }

  public sendCommand<T extends MobileCommandType>(
    type: T,
    payload: CommandPayloadMap[T],
    baseVersion?: number,
  ): string | null {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return null;
    }
    const commandId = generateId();
    const msg = {
      v: 1,
      type,
      messageId: generateId(),
      commandId,
      sessionId: this.sessionId,
      timestampMs: Date.now(),
      baseVersion,
      payload,
    };
    this.ws.send(JSON.stringify(msg));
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
      this.handlers.onOpen();
    };

    ws.onmessage = (ev) => {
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
