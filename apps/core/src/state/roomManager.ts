import type { IncomingMessage, Server as HttpServer } from 'node:http';
import path from 'node:path';
import type { Duplex } from 'node:stream';
import type { VideoTrack } from '@yuno/protocol';
import { PairingService } from '../pairing/pairingService.js';
import type { SleepInhibitor } from '../system/inhibitor.js';
import { WsHub } from '../ws/hub.js';
import { LibraryStore } from './libraryStore.js';
import { PlaybackEngine } from './playbackMachine.js';
import { SessionStore } from './sessionStore.js';

export interface RoomContext {
  roomId: string;
  engine: PlaybackEngine;
  pairing: PairingService;
  store: SessionStore;
  library: LibraryStore;
  hub: WsHub;
  tvHomeFeed: VideoTrack[];
  tvHomeFeedByApp: Record<string, VideoTrack[]>;
  tvRelatedFeed: {
    videoId: string;
    playlistId?: string;
    playlistTitle?: string;
    playlistTracks?: VideoTrack[];
    tracks: VideoTrack[];
  } | null;
  lastActivityMs: number;
}

export class RoomManager {
  private rooms = new Map<string, RoomContext>();

  constructor(
    private readonly options: {
      baseDataDir: string;
      deviceName: string;
      lanUrl: string;
      mdnsUrl: string | null;
      inhibitor: SleepInhibitor;
      allowRemoteScreen: boolean;
      defaultRoom: RoomContext;
    },
  ) {
    this.rooms.set('default', options.defaultRoom);
  }

  public getDefaultRoom(): RoomContext {
    return this.options.defaultRoom;
  }

  public getOrCreateRoom(rawRoomId?: string | null): RoomContext {
    const cleanId = rawRoomId?.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'default';
    const existing = this.rooms.get(cleanId);
    if (existing) {
      existing.lastActivityMs = Date.now();
      return existing;
    }

    const roomDataDir = path.join(this.options.baseDataDir, 'rooms', cleanId);
    const store = new SessionStore(roomDataDir);
    const library = new LibraryStore(roomDataDir);
    const persisted = store.loadSync();
    library.loadSync();

    const pairing = new PairingService({
      lanUrl: this.options.lanUrl,
      mdnsUrl: this.options.mdnsUrl,
      initialDevices: persisted?.pairedDevices,
    });
    // Ensure pairing code is unique across all active rooms
    while (this.hasPairingCodeCollision(pairing.getPairingInfo().code, cleanId)) {
      pairing.rotatePairingCode();
    }

    const engine = new PlaybackEngine({
      sessionId: persisted?.sessionId,
      deviceName: this.options.deviceName,
      pairing: pairing.getPairingInfo(),
      seed: persisted?.session,
      connectedDevices: pairing.getConnectedDevicesList(),
    });

    const hub = new WsHub({
      engine,
      pairing,
      store,
      inhibitor: this.options.inhibitor,
      library,
      allowRemoteScreen: this.options.allowRemoteScreen,
    });

    const ctx: RoomContext = {
      roomId: cleanId,
      engine,
      pairing,
      store,
      library,
      hub,
      tvHomeFeed: [],
      tvHomeFeedByApp: {},
      tvRelatedFeed: null,
      lastActivityMs: Date.now(),
    };
    this.rooms.set(cleanId, ctx);
    return ctx;
  }

  public findRoomByScreenToken(
    token: string | null,
    roomId?: string | null,
  ): RoomContext | null {
    if (roomId) {
      const r = this.rooms.get(roomId);
      if (r && r.pairing.verifyScreenToken(token)) return r;
    }
    for (const room of this.rooms.values()) {
      if (room.pairing.verifyScreenToken(token)) return room;
    }
    return null;
  }

  public findRoomByMobileToken(token: string | null): RoomContext | null {
    if (!token) return null;
    for (const room of this.rooms.values()) {
      if (room.pairing.authenticateMobileToken(token)) {
        room.lastActivityMs = Date.now();
        return room;
      }
    }
    return null;
  }

  public exchangePairingCode(
    code: string,
    deviceName?: string,
  ): {
    room: RoomContext;
    deviceId: string;
    deviceToken: string;
    name: string;
  } | null {
    for (const room of this.rooms.values()) {
      const res = room.pairing.exchangePairingCode(code, deviceName);
      if (res) {
        room.lastActivityMs = Date.now();
        return { room, ...res };
      }
    }
    return null;
  }

  public updateAllLanUrls(lanUrl: string): void {
    for (const room of this.rooms.values()) {
      room.pairing.updateLanUrl(lanUrl);
      room.engine.updatePairing(room.pairing.getPairingInfo());
      room.hub.broadcastState();
    }
  }

  public attach(server: HttpServer): void {
    server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const token = url.searchParams.get('token');
      const roomId = url.searchParams.get('roomId');

      if (url.pathname === '/ws/screen') {
        const room = this.findRoomByScreenToken(token, roomId);
        if (!room) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }
        room.hub.handleUpgrade(req, socket, head);
        return;
      }

      if (url.pathname === '/ws/mobile') {
        const room = this.findRoomByMobileToken(token);
        if (!room) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }
        room.hub.handleUpgrade(req, socket, head);
        return;
      }

      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
    });
  }

  public async closeAll(): Promise<void> {
    await Promise.all(Array.from(this.rooms.values()).map((r) => r.hub.close()));
  }

  private hasPairingCodeCollision(code: string, excludeRoomId: string): boolean {
    for (const [id, room] of this.rooms.entries()) {
      if (id !== excludeRoomId && room.pairing.getPairingInfo().code === code) {
        return true;
      }
    }
    return false;
  }
}
