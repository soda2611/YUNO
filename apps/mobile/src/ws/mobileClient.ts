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
  private ablyWs: WebSocket | null = null;
  private ablyChannel: string | null = null;
  private ablyAttached = false;
  private ablyDisabled = false;
  private ablyReconnectTimer: number | null = null;
  private ablyRefreshTimer: number | null = null;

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
    void this.connectAbly();
  }

  public stop(): void {
    this.closedByCaller = true;
    window.removeEventListener('online', this.handleWake);
    window.removeEventListener('pageshow', this.handleWake);
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ablyReconnectTimer !== null) {
      window.clearTimeout(this.ablyReconnectTimer);
      this.ablyReconnectTimer = null;
    }
    if (this.ablyRefreshTimer !== null) {
      window.clearTimeout(this.ablyRefreshTimer);
      this.ablyRefreshTimer = null;
    }
    this.pendingMessages = [];
    this.ws?.close();
    this.ws = null;
    this.ablyAttached = false;
    this.ablyWs?.close();
    this.ablyWs = null;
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
    const sentFastOnly = this.trySendAblyFastPath(type, payload, commandId);
    if (sentFastOnly) {
      return commandId;
    }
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

  private trySendAblyFastPath<T extends MobileCommandType>(
    type: T,
    payload: CommandPayloadMap[T],
    commandId: string,
  ): boolean {
    if (!this.ablyAttached || !this.ablyChannel || this.ablyWs?.readyState !== WebSocket.OPEN) {
      return false;
    }

    let screenType: string | null = null;
    let screenPayload: Record<string, unknown> = payload as unknown as Record<string, unknown>;
    let fastOnly = false;

    switch (type) {
      case 'cmd.dpad':
        screenType = 'screen.dpad';
        fastOnly = true;
        break;
      case 'cmd.game_input':
        screenType = 'screen.game_input';
        fastOnly = true;
        break;
      case 'cmd.play':
        screenType = 'screen.play';
        screenPayload = {};
        break;
      case 'cmd.pause':
        screenType = 'screen.pause';
        screenPayload = {};
        break;
      case 'cmd.seek':
        screenType = 'screen.seek';
        break;
      case 'cmd.set_volume':
        screenType = 'screen.set_volume';
        break;
      case 'cmd.set_mute':
        screenType = 'screen.set_volume';
        screenPayload = { muted: (payload as { muted: boolean }).muted };
        break;
      default:
        return false;
    }

    try {
      this.ablyWs.send(
        JSON.stringify({
          action: 15,
          channel: this.ablyChannel,
          messages: [
            {
              name: 'fast',
              data: JSON.stringify({
                v: 1,
                type: screenType,
                commandId,
                payload: screenPayload,
                timestampMs: Date.now(),
              }),
            },
          ],
        }),
      );
      return fastOnly;
    } catch {
      return false;
    }
  }

  private async connectAbly(): Promise<void> {
    if (this.closedByCaller || this.ablyDisabled) return;
    if (
      this.ablyWs &&
      (this.ablyWs.readyState === WebSocket.OPEN ||
        this.ablyWs.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    try {
      const base = this.serverUrl ? this.serverUrl.replace(/\/+$/, '') : '';
      const tokenRes = await fetch(`${base}/api/realtime/token`, {
        headers: { Authorization: `Bearer ${this.token}` },
      });
      if (!tokenRes.ok) {
        this.scheduleAblyReconnect();
        return;
      }
      const data = (await tokenRes.json()) as {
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

      this.ablyChannel = data.channel;
      const ws = new WebSocket(
        `wss://realtime.ably.io/?accessToken=${encodeURIComponent(authData.token)}&format=json&v=3`,
      );
      this.ablyWs = ws;

      ws.onopen = () => {
        if (this.ablyChannel) {
          ws.send(JSON.stringify({ action: 10, channel: this.ablyChannel }));
        }
        if (this.ablyRefreshTimer !== null) {
          window.clearTimeout(this.ablyRefreshTimer);
        }
        this.ablyRefreshTimer = window.setTimeout(() => {
          this.ablyAttached = false;
          ws.close();
        }, 50 * 60_000);
      };

      ws.onmessage = (ev) => {
        try {
          const frame = JSON.parse(String(ev.data)) as { action?: number };
          if (frame.action === 11) {
            this.ablyAttached = true;
          }
        } catch {
          // ignore
        }
      };

      ws.onclose = () => {
        if (this.ablyWs === ws) {
          this.ablyWs = null;
          this.ablyAttached = false;
        }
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
