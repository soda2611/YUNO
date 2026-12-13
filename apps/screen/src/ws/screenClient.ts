import type {
  CoreToScreenMessage,
  ScreenToCoreMessage,
} from '@yuno/protocol';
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
  private sessionId = 'screen-bootstrap';

  constructor(private readonly handlers: ScreenClientHandlers) {}

  public start(): void {
    this.closedByCaller = false;
    void this.connect();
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

  private async connect(): Promise<void> {
    if (this.closedByCaller) return;

    try {
      const res = await fetch('/api/screen/bootstrap');
      if (!res.ok) {
        throw new Error(`Bootstrap HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        screenToken: string;
        sessionId: string;
      };
      this.sessionId = data.sessionId;

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws/screen?token=${encodeURIComponent(data.screenToken)}`;
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        this.reconnectAttempt = 0;
        this.handlers.onOpen();
      };

      ws.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(String(ev.data)) as CoreToScreenMessage;
          if (parsed.sessionId) {
            this.sessionId = parsed.sessionId;
          }
          this.handlers.onMessage(parsed);
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (this.ws === ws) this.ws = null;
        this.handlers.onClose();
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
}
