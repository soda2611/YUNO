import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  LibrarySnapshotSchema,
  MobileCommandSchema,
  PersistedSessionSeedSchema,
  StoredPairedDeviceSchema,
  VideoTrackSchema,
  type LibrarySnapshot,
  type VideoTrack,
} from '@yuno/protocol';
import QRCode from 'qrcode';
import { z } from 'zod';
import type { CoreConfig } from '../config.js';
import type { LocalMediaLibrary } from '../media/localMedia.js';
import type { PairingService } from '../pairing/pairingService.js';
import type { LibraryStore } from '../state/libraryStore.js';
import type { PlaybackEngine, TransitionEffects } from '../state/playbackMachine.js';
import type { RoomContext, RoomManager } from '../state/roomManager.js';
import { getRoomAblyChannel, mintAblyTokenRequest } from '../realtime/ablyToken.js';
import { YouTubeClient, YouTubeServiceError } from '../youtube/client.js';

const PairExchangeBodySchema = z.object({
  pairCode: z.string().min(4).max(16),
  deviceName: z.string().max(40).optional(),
});

const PairResumeBodySchema = z.object({
  roomId: z.string().min(1).max(64),
  deviceId: z.string().min(1).max(128),
  deviceToken: z.string().min(16).max(256),
  deviceName: z.string().max(40).optional(),
  session: PersistedSessionSeedSchema.optional(),
  library: LibrarySnapshotSchema.partial().optional(),
});

const ScreenRestoreBodySchema = z.object({
  session: PersistedSessionSeedSchema.optional(),
  library: LibrarySnapshotSchema.partial().optional(),
  pairedDevices: z.array(StoredPairedDeviceSchema).max(50).optional(),
});

const LibrarySyncBodySchema = LibrarySnapshotSchema.partial();

const ResolveBodySchema = z.object({
  input: z.string().min(1).max(500),
});

const ToggleChannelBodySchema = z.object({
  channelId: z.string().min(1),
  title: z.string().min(1),
  thumbnailUrl: z.string().optional(),
});

function isLoopbackIp(addr: string | undefined): boolean {
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

export function createHttpApp(options: {
  config: CoreConfig;
  engine: PlaybackEngine;
  pairing: PairingService;
  youtube: YouTubeClient;
  library?: LibraryStore;
  localMedia?: LocalMediaLibrary;
  rooms?: RoomManager;
  onPaired?: () => void;
  onEffects?: (effects: TransitionEffects) => void;
  onLibraryUpdated?: (snapshot: LibrarySnapshot) => void;
}) {
  const {
    config,
    engine,
    pairing,
    youtube,
    library,
    localMedia,
    rooms,
    onPaired,
    onEffects,
    onLibraryUpdated,
  } = options;
  const app = express();
  let tvHomeFeed: VideoTrack[] = [];
  const tvHomeFeedByApp: Record<string, VideoTrack[]> = {};
  let tvRelatedFeed: {
    videoId: string;
    playlistId?: string;
    playlistTitle?: string;
    playlistTracks?: VideoTrack[];
    tracks: VideoTrack[];
  } | null = null;

  const allowRemoteScreen = Boolean(config.publicUrl);

  const resolveScreenRoom = (req: Request): RoomContext | null => {
    if (!rooms) return null;
    const rawRoom =
      (typeof req.query.roomId === 'string' ? req.query.roomId : undefined) ??
      (typeof req.headers['x-yuno-room'] === 'string' ? req.headers['x-yuno-room'] : undefined);
    return rooms.getOrCreateRoom(rawRoom);
  };

  const canAccessScreen = (req: Request, room: RoomContext | null): boolean => {
    if (isLoopbackIp(req.socket.remoteAddress)) return true;
    if (!allowRemoteScreen) return false;
    const headerToken =
      typeof req.headers['x-yuno-screen-token'] === 'string'
        ? req.headers['x-yuno-screen-token']
        : typeof req.query.token === 'string'
          ? req.query.token
          : null;
    const targetPairing = room?.pairing ?? pairing;
    return targetPairing.verifyScreenToken(headerToken);
  };

  app.disable('x-powered-by');
  app.use(express.json({ limit: '512kb' }));

  // Allow standalone Remote web apps on any origin to connect to TV Core over LAN
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, x-yuno-room, x-yuno-screen-token',
    );
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  const requireMobileAuth = (req: Request, res: Response, next: NextFunction) => {
    const auth = req.headers.authorization;
    const token = auth?.startsWith('Bearer ') ? auth.slice(7).trim() : null;
    if (rooms) {
      const room = rooms.findRoomByMobileToken(token);
      if (!room) {
        res.status(401).json({
          error: { code: 'UNAUTHORIZED', message: 'Device pairing required.' },
        });
        return;
      }
      (req as Request & { yunoRoom?: RoomContext }).yunoRoom = room;
      next();
      return;
    }
    const device = pairing.authenticateMobileToken(token);
    if (!device) {
      res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Device pairing required.' },
      });
      return;
    }
    next();
  };

  app.get('/api/health', (_req: Request, res: Response) => {
    const state = engine.getState();
    res.json({
      ok: true,
      name: 'YUNO Core',
      version: '0.1.0',
      deviceName: config.deviceName,
      screenConnected: state.screenConnected,
      playbackStatus: state.playback.status,
      searchEnabled: youtube.isSearchEnabled(),
      lanUrl: state.pairing.lanUrl,
    });
  });

  app.get('/api/screen/bootstrap', (req: Request, res: Response) => {
    if (!allowRemoteScreen && !isLoopbackIp(req.socket.remoteAddress)) {
      res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'Screen bootstrap is local-only.' },
      });
      return;
    }
    const room = resolveScreenRoom(req);
    const targetPairing = room?.pairing ?? pairing;
    const targetEngine = room?.engine ?? engine;
    res.json({
      roomId: room?.roomId ?? 'default',
      screenToken: targetPairing.getScreenBootstrapToken(),
      sessionId: targetEngine.getState().sessionId,
      deviceName: config.deviceName,
    });
  });

  app.get('/api/screen/state', (req: Request, res: Response) => {
    const room = resolveScreenRoom(req);
    if (!canAccessScreen(req, room)) {
      res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'Screen state is local-only.' },
      });
      return;
    }
    const targetPairing = room?.pairing ?? pairing;
    const targetEngine = room?.engine ?? engine;
    const freshPairing = targetPairing.getPairingInfo();
    if (freshPairing.code !== targetEngine.getState().pairing.code) {
      targetEngine.updatePairing(freshPairing);
    }
    res.json({ state: targetEngine.getState() });
  });

  app.get('/api/screen/library', (req: Request, res: Response) => {
    const room = resolveScreenRoom(req);
    if (!canAccessScreen(req, room)) {
      res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'Screen library is local-only.' },
      });
      return;
    }
    const targetLib = room?.library ?? library;
    res.json(
      targetLib?.getSnapshot() ?? { history: [], favorites: [], channels: [] },
    );
  });

  app.get('/api/screen/realtime-token', (req: Request, res: Response) => {
    const room = resolveScreenRoom(req);
    if (!canAccessScreen(req, room)) {
      res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'Screen realtime token is local-only.' },
      });
      return;
    }
    if (!config.ablyApiKey) {
      res.json({ enabled: false });
      return;
    }
    const channel = getRoomAblyChannel(room?.roomId ?? 'default');
    const tokenRequest = mintAblyTokenRequest(config.ablyApiKey, channel);
    if (!tokenRequest) {
      res.json({ enabled: false });
      return;
    }
    res.json({ enabled: true, channel, tokenRequest });
  });

  app.get('/api/screen/backup', (req: Request, res: Response) => {
    const room = resolveScreenRoom(req);
    if (!canAccessScreen(req, room)) {
      res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'Screen backup is local-only.' },
      });
      return;
    }
    const targetEngine = room?.engine ?? engine;
    const targetPairing = room?.pairing ?? pairing;
    const targetLib = room?.library ?? library;
    res.json({
      roomId: room?.roomId ?? 'default',
      sessionId: targetEngine.getState().sessionId,
      session: targetEngine.getPersistenceSnapshot(),
      library: targetLib?.getSnapshot() ?? { history: [], favorites: [], channels: [] },
      pairedDevices: targetPairing.exportStoredDevices(),
      savedAtMs: Date.now(),
    });
  });

  app.post('/api/screen/restore', (req: Request, res: Response) => {
    const room = resolveScreenRoom(req);
    if (!canAccessScreen(req, room)) {
      res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'Screen restore is local-only.' },
      });
      return;
    }
    const parsed = ScreenRestoreBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'INVALID_BODY', message: 'Invalid restore payload.' },
      });
      return;
    }

    const targetEngine = room?.engine ?? engine;
    const targetPairing = room?.pairing ?? pairing;
    const targetLib = room?.library ?? library;

    let devicesRestored = 0;
    if (parsed.data.pairedDevices && parsed.data.pairedDevices.length > 0) {
      devicesRestored = targetPairing.restoreDevices(parsed.data.pairedDevices);
      if (devicesRestored > 0) {
        targetEngine.setDevices(targetPairing.getConnectedDevicesList());
      }
    }

    let librarySnapshot: LibrarySnapshot = targetLib?.getSnapshot() ?? {
      history: [],
      favorites: [],
      channels: [],
    };
    if (targetLib && parsed.data.library) {
      librarySnapshot = targetLib.mergeSnapshot(parsed.data.library);
      if (room) {
        room.hub.broadcastLibraryUpdate(librarySnapshot);
      } else {
        onLibraryUpdated?.(librarySnapshot);
      }
    }

    if (parsed.data.session) {
      const effects = targetEngine.hydrateFromSeed(parsed.data.session);
      if (room) {
        room.hub.applyExternalEffects(effects);
      } else {
        onEffects?.(effects);
      }
    }

    if (devicesRestored > 0) {
      if (room) {
        room.hub.broadcastState();
        void room.hub.persistNow();
      } else {
        onPaired?.();
      }
    }

    res.json({
      ok: true,
      devicesRestored,
      state: targetEngine.getState(),
      library: librarySnapshot,
    });
  });

  app.get('/api/screen/qr', async (req: Request, res: Response) => {
    const room = resolveScreenRoom(req);
    if (!allowRemoteScreen && !isLoopbackIp(req.socket.remoteAddress)) {
      res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'Screen QR is local-only.' },
      });
      return;
    }
    const targetPairing = room?.pairing ?? pairing;
    const targetEngine = room?.engine ?? engine;
    const freshPairing = targetPairing.getPairingInfo();
    if (freshPairing.code !== targetEngine.getState().pairing.code) {
      targetEngine.updatePairing(freshPairing);
    }
    const { lanUrl, code } = freshPairing;
    const targetUrl = config.publicRemoteUrl
      ? `${config.publicRemoteUrl}/?pair=${encodeURIComponent(code)}&server=${encodeURIComponent(lanUrl)}`
      : `${lanUrl}/?pair=${encodeURIComponent(code)}`;
    try {
      const svg = await QRCode.toString(targetUrl, {
        type: 'svg',
        margin: 1,
        color: { dark: '#0A0A0C', light: '#FFFFFF' },
      });
      res.setHeader('Content-Type', 'image/svg+xml');
      res.setHeader('Cache-Control', 'no-store');
      res.send(svg);
    } catch {
      res.status(500).end();
    }
  });

  app.post('/api/screen/rotate-code', (req: Request, res: Response) => {
    const room = resolveScreenRoom(req);
    if (!canAccessScreen(req, room)) {
      res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'Screen rotate is local-only.' },
      });
      return;
    }
    const targetPairing = room?.pairing ?? pairing;
    const targetEngine = room?.engine ?? engine;
    const nextPairing = targetPairing.rotatePairingCode();
    targetEngine.updatePairing(nextPairing);
    room?.hub.broadcastState();
    res.json({ ok: true, state: targetEngine.getState() });
  });

  app.post('/api/screen/command', (req: Request, res: Response) => {
    const room = resolveScreenRoom(req);
    if (!canAccessScreen(req, room)) {
      res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'Screen command is local-only.' },
      });
      return;
    }
    const raw = req.body as { type?: unknown; payload?: unknown } | undefined;
    const candidate = {
      v: 1,
      type: raw?.type,
      messageId: randomUUID(),
      commandId: randomUUID(),
      timestampMs: Date.now(),
      payload: raw?.payload ?? {},
    };
    const parsed = MobileCommandSchema.safeParse(candidate);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'INVALID_COMMAND', message: 'Invalid TV command.' },
      });
      return;
    }
    const targetEngine = room?.engine ?? engine;
    const result = targetEngine.handleMobileCommand(parsed.data, 'tv-screen');
    if (room) {
      room.hub.applyExternalEffects(result.effects);
    } else {
      onEffects?.(result.effects);
    }
    res.json({
      ok: result.ok,
      error: result.error,
      state: targetEngine.getState(),
    });
  });

  app.post('/api/screen/home-feed', (req: Request, res: Response) => {
    const room = resolveScreenRoom(req);
    if (!canAccessScreen(req, room)) {
      res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      return;
    }
    const parsed = z
      .object({
        appId: z.enum(['youtube', 'ytmusic']).optional(),
        tracks: z.array(z.unknown()).max(80),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'INVALID_BODY', message: 'Invalid home feed payload.' },
      });
      return;
    }
    const feedAppId = parsed.data.appId ?? 'youtube';
    const validTracks = parsed.data.tracks
      .map((item) => VideoTrackSchema.safeParse(item))
      .filter((r): r is { success: true; data: VideoTrack } => r.success)
      .map((r) => r.data);
    if (room) {
      room.tvHomeFeedByApp[feedAppId] = validTracks;
      if (feedAppId === 'youtube') room.tvHomeFeed = validTracks;
      room.hub.broadcastFeedUpdate({
        kind: 'home',
        appId: feedAppId,
        tracks: validTracks,
      });
    } else {
      tvHomeFeedByApp[feedAppId] = validTracks;
      if (feedAppId === 'youtube') tvHomeFeed = validTracks;
    }
    res.json({ ok: true, count: validTracks.length });
  });

  app.post('/api/screen/related-feed', (req: Request, res: Response) => {
    const room = resolveScreenRoom(req);
    if (!canAccessScreen(req, room)) {
      res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Forbidden.' } });
      return;
    }
    const parsed = z
      .object({
        videoId: z.string().min(1).max(32),
        playlistId: z.string().min(2).max(128).optional(),
        playlistTitle: z.string().max(200).optional(),
        playlistTracks: z.array(z.unknown()).max(80).optional(),
        tracks: z.array(z.unknown()).max(50),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'INVALID_BODY', message: 'Invalid related feed payload.' },
      });
      return;
    }
    const validTracks = parsed.data.tracks
      .map((item) => VideoTrackSchema.safeParse(item))
      .filter((r): r is { success: true; data: VideoTrack } => r.success)
      .map((r) => r.data);
    const validPlaylistTracks = (parsed.data.playlistTracks ?? [])
      .map((item) => VideoTrackSchema.safeParse(item))
      .filter((r): r is { success: true; data: VideoTrack } => r.success)
      .map((r) => r.data);
    const payload = {
      videoId: parsed.data.videoId,
      ...(parsed.data.playlistId ? { playlistId: parsed.data.playlistId } : {}),
      ...(parsed.data.playlistTitle ? { playlistTitle: parsed.data.playlistTitle } : {}),
      ...(validPlaylistTracks.length > 0 ? { playlistTracks: validPlaylistTracks } : {}),
      tracks: validTracks,
    };
    if (room) {
      room.tvRelatedFeed = payload;
      room.hub.broadcastFeedUpdate({
        kind: 'related',
        videoId: payload.videoId,
        playlistId: payload.playlistId,
        playlistTitle: payload.playlistTitle,
        playlistTracks: payload.playlistTracks,
        tracks: validTracks,
      });
    } else {
      tvRelatedFeed = payload;
    }
    res.json({
      ok: true,
      count: validTracks.length,
      playlistCount: validPlaylistTracks.length,
    });
  });

  app.post('/api/pair/exchange', (req: Request, res: Response) => {
    const parsed = PairExchangeBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'INVALID_BODY', message: 'Pairing code is required.' },
      });
      return;
    }

    if (rooms) {
      const exchanged = rooms.exchangePairingCode(
        parsed.data.pairCode,
        parsed.data.deviceName,
      );
      if (!exchanged) {
        res.status(401).json({
          error: {
            code: 'INVALID_PAIR_CODE',
            message: 'Invalid or expired pairing code.',
          },
        });
        return;
      }
      exchanged.room.engine.setDevices(exchanged.room.pairing.getConnectedDevicesList());
      exchanged.room.hub.broadcastState();
      void exchanged.room.hub.persistNow();
      res.json({
        roomId: exchanged.room.roomId,
        deviceId: exchanged.deviceId,
        deviceToken: exchanged.deviceToken,
        deviceName: exchanged.name,
        sessionId: exchanged.room.engine.getState().sessionId,
      });
      return;
    }

    const result = pairing.exchangePairingCode(
      parsed.data.pairCode,
      parsed.data.deviceName,
    );
    if (!result) {
      res.status(401).json({
        error: {
          code: 'INVALID_PAIR_CODE',
          message: 'Invalid or expired pairing code.',
        },
      });
      return;
    }

    engine.setDevices(pairing.getConnectedDevicesList());
    onPaired?.();

    res.json({
      roomId: 'default',
      deviceId: result.deviceId,
      deviceToken: result.deviceToken,
      deviceName: result.name,
      sessionId: engine.getState().sessionId,
    });
  });

  app.post('/api/pair/resume', (req: Request, res: Response) => {
    const parsed = PairResumeBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'INVALID_BODY', message: 'Invalid resume payload.' },
      });
      return;
    }

    const { roomId, deviceId, deviceToken, deviceName, session: sessionSeed, library: incomingLib } =
      parsed.data;

    // 1. If token is already valid on this server, return current room directly.
    if (rooms) {
      const existingRoom = rooms.findRoomByMobileToken(deviceToken);
      if (existingRoom) {
        let libSnap = existingRoom.library.getSnapshot();
        if (incomingLib && existingRoom.library.isEmpty()) {
          libSnap = existingRoom.library.mergeSnapshot(incomingLib);
          existingRoom.hub.broadcastLibraryUpdate(libSnap);
        }
        res.json({
          ok: true,
          restored: false,
          roomId: existingRoom.roomId,
          sessionId: existingRoom.engine.getState().sessionId,
          state: existingRoom.engine.getState(),
          library: libSnap,
        });
        return;
      }

      // 2. Allow resuming into high-entropy named rooms (UUIDv4 generated by TV)
      //    when the relay server restarted and lost in-memory/ephemeral state.
      const cleanRoomId = roomId.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
      if (!cleanRoomId || cleanRoomId === 'default' || cleanRoomId.length < 16) {
        res.status(401).json({
          error: { code: 'UNAUTHORIZED', message: 'Session cannot be resumed.' },
        });
        return;
      }

      const room = rooms.getOrCreateRoom(cleanRoomId);
      const resumed = room.pairing.resumeDevice({
        deviceId,
        deviceToken,
        name: deviceName,
      });
      if (!resumed) {
        res.status(401).json({
          error: { code: 'REVOKED', message: 'Device was disconnected.' },
        });
        return;
      }

      room.engine.setDevices(room.pairing.getConnectedDevicesList());
      if (sessionSeed) {
        const effects = room.engine.hydrateFromSeed(sessionSeed);
        room.hub.applyExternalEffects(effects);
      }
      let libSnap = room.library.getSnapshot();
      if (incomingLib) {
        libSnap = room.library.mergeSnapshot(incomingLib);
        room.hub.broadcastLibraryUpdate(libSnap);
      }
      room.hub.broadcastState();
      void room.hub.persistNow();

      res.json({
        ok: true,
        restored: true,
        roomId: room.roomId,
        sessionId: room.engine.getState().sessionId,
        state: room.engine.getState(),
        library: libSnap,
      });
      return;
    }

    // Single-room fallback (e.g. unit tests without RoomManager)
    const existingDevice = pairing.authenticateMobileToken(deviceToken);
    if (!existingDevice) {
      res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Device pairing required.' },
      });
      return;
    }
    const libSnap = library?.getSnapshot() ?? { history: [], favorites: [], channels: [] };
    res.json({
      ok: true,
      restored: false,
      roomId: 'default',
      sessionId: engine.getState().sessionId,
      state: engine.getState(),
      library: libSnap,
    });
  });

  app.post('/api/pair/disconnect', requireMobileAuth, (req: Request, res: Response) => {
    const auth = req.headers.authorization;
    const token = auth?.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    const room = (req as Request & { yunoRoom?: RoomContext }).yunoRoom;
    const targetPairing = room?.pairing ?? pairing;
    const targetEngine = room?.engine ?? engine;
    const targetHub = room?.hub;

    const removed = token ? targetPairing.removeDeviceByToken(token) : null;
    if (removed) {
      targetHub?.disconnectMobileDevice(removed.deviceId);
      targetEngine.setDevices(targetPairing.getConnectedDevicesList());
      targetHub?.broadcastState();
      void targetHub?.persistNow();
    }
    res.json({ ok: true });
  });

  app.get('/api/session', requireMobileAuth, (req: Request, res: Response) => {
    const room = (req as Request & { yunoRoom?: RoomContext }).yunoRoom;
    res.json({
      roomId: room?.roomId ?? 'default',
      state: (room?.engine ?? engine).getState(),
      searchEnabled: youtube.isSearchEnabled(),
    });
  });

  app.get('/api/realtime/token', requireMobileAuth, (req: Request, res: Response) => {
    if (!config.ablyApiKey) {
      res.json({ enabled: false });
      return;
    }
    const room = (req as Request & { yunoRoom?: RoomContext }).yunoRoom;
    const channel = getRoomAblyChannel(room?.roomId ?? 'default');
    const tokenRequest = mintAblyTokenRequest(config.ablyApiKey, channel);
    if (!tokenRequest) {
      res.json({ enabled: false });
      return;
    }
    res.json({ enabled: true, channel, tokenRequest });
  });

  app.post('/api/resolve', requireMobileAuth, async (req: Request, res: Response) => {
    const parsed = ResolveBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'INVALID_BODY', message: 'Provide a YouTube link or ID.' },
      });
      return;
    }

    try {
      const track = await youtube.resolveVideo(parsed.data.input);
      res.json({ track });
    } catch (err) {
      if (err instanceof YouTubeServiceError) {
        res.status(err.statusCode).json({
          error: { code: err.code, message: err.message },
        });
        return;
      }
      res.status(502).json({
        error: { code: 'UPSTREAM_ERROR', message: 'Failed to resolve YouTube video.' },
      });
    }
  });

  app.get('/api/search', requireMobileAuth, async (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const page = Number(req.query.page ?? 0) || 0;
    try {
      const results = await youtube.searchVideos(q, page);
      res.json({ results });
    } catch (err) {
      if (err instanceof YouTubeServiceError) {
        res.status(err.statusCode).json({
          error: { code: err.code, message: err.message },
        });
        return;
      }
      res.status(502).json({
        error: { code: 'UPSTREAM_ERROR', message: 'YouTube search failed.' },
      });
    }
  });

  app.get('/api/feed', requireMobileAuth, async (req: Request, res: Response) => {
    const room = (req as Request & { yunoRoom?: RoomContext }).yunoRoom;
    const currentApp = (room?.engine ?? engine).getState().activeApp;
    const feedAppId = currentApp === 'ytmusic' ? 'ytmusic' : 'youtube';
    const activeFeed = room
      ? (room.tvHomeFeedByApp[feedAppId] ?? (feedAppId === 'youtube' ? room.tvHomeFeed : []))
      : (tvHomeFeedByApp[feedAppId] ?? (feedAppId === 'youtube' ? tvHomeFeed : []));
    const rawCategory = typeof req.query.category === 'string' ? req.query.category : undefined;
    const category = feedAppId === 'ytmusic' ? (rawCategory || '10') : rawCategory;
    const page = Number(req.query.page ?? 0) || 0;
    if (feedAppId === 'ytmusic') {
      const pageSize = 20;
      const slice = activeFeed.slice(page * pageSize, (page + 1) * pageSize);
      res.json({ results: slice, regionCode: config.regionCode, source: 'tv-ytmusic' });
      return;
    }
    if (!rawCategory && activeFeed.length > 0) {
      const pageSize = 20;
      const slice = activeFeed.slice(page * pageSize, (page + 1) * pageSize);
      if (slice.length > 0) {
        res.json({ results: slice, regionCode: config.regionCode, source: 'tv-youtube' });
        return;
      }
    }
    try {
      const results = await youtube.getPopularVideos(category, config.regionCode, page);
      res.json({ results, regionCode: config.regionCode });
    } catch (err) {
      if (err instanceof YouTubeServiceError) {
        res.status(err.statusCode).json({
          error: { code: err.code, message: err.message },
        });
        return;
      }
      res.status(502).json({
        error: { code: 'UPSTREAM_ERROR', message: 'Failed to load YouTube feed.' },
      });
    }
  });

  app.get('/api/related', requireMobileAuth, async (req: Request, res: Response) => {
    const room = (req as Request & { yunoRoom?: RoomContext }).yunoRoom;
    const activeRelated = room ? room.tvRelatedFeed : tvRelatedFeed;
    const videoId = typeof req.query.videoId === 'string' ? req.query.videoId : '';
    if (!videoId) {
      res.json({ results: [] });
      return;
    }
    if (
      activeRelated &&
      activeRelated.videoId === videoId &&
      (activeRelated.tracks.length > 0 || (activeRelated.playlistTracks?.length ?? 0) > 0)
    ) {
      res.json({
        results: activeRelated.tracks,
        playlistId: activeRelated.playlistId,
        playlistTitle: activeRelated.playlistTitle,
        playlistTracks: activeRelated.playlistTracks ?? [],
        source: 'tv-youtube',
      });
      return;
    }
    try {
      const results = await youtube.getRelatedVideos(videoId, config.regionCode);
      res.json({ results });
    } catch (err) {
      if (err instanceof YouTubeServiceError) {
        res.status(err.statusCode).json({
          error: { code: err.code, message: err.message },
        });
        return;
      }
      res.status(502).json({
        error: { code: 'UPSTREAM_ERROR', message: 'Failed to load related videos.' },
      });
    }
  });

  app.get('/api/channel/:channelId/videos', requireMobileAuth, async (req: Request, res: Response) => {
    const channelId = String(req.params.channelId ?? '');
    try {
      const data = await youtube.getChannelVideos(channelId);
      res.json(data);
    } catch (err) {
      if (err instanceof YouTubeServiceError) {
        res.status(err.statusCode).json({
          error: { code: err.code, message: err.message },
        });
        return;
      }
      res.status(502).json({
        error: { code: 'UPSTREAM_ERROR', message: 'Failed to load channel videos.' },
      });
    }
  });

  app.get('/api/library', requireMobileAuth, (req: Request, res: Response) => {
    const targetLib = (req as Request & { yunoRoom?: RoomContext }).yunoRoom?.library ?? library;
    res.json(
      targetLib?.getSnapshot() ?? { history: [], favorites: [], channels: [] },
    );
  });

  app.post('/api/library/sync', requireMobileAuth, (req: Request, res: Response) => {
    const room = (req as Request & { yunoRoom?: RoomContext }).yunoRoom;
    const targetLib = room?.library ?? library;
    const parsed = LibrarySyncBodySchema.safeParse(req.body);
    if (!parsed.success || !targetLib) {
      res.status(400).json({
        error: { code: 'INVALID_BODY', message: 'Invalid library payload.' },
      });
      return;
    }
    const merged = targetLib.mergeSnapshot(parsed.data);
    if (room) {
      room.hub.broadcastLibraryUpdate(merged);
    } else {
      onLibraryUpdated?.(merged);
    }
    res.json(merged);
  });

  app.post('/api/library/favorites/toggle', requireMobileAuth, (req: Request, res: Response) => {
    const room = (req as Request & { yunoRoom?: RoomContext }).yunoRoom;
    const targetLib = room?.library ?? library;
    const parsed = VideoTrackSchema.safeParse(req.body);
    if (!parsed.success || !targetLib) {
      res.status(400).json({
        error: { code: 'INVALID_BODY', message: 'Invalid video track.' },
      });
      return;
    }
    const result = targetLib.toggleFavorite(parsed.data);
    if (room) {
      room.hub.broadcastLibraryUpdate(result.library);
    } else {
      onLibraryUpdated?.(result.library);
    }
    res.json(result);
  });

  app.post('/api/library/channels/toggle', requireMobileAuth, (req: Request, res: Response) => {
    const room = (req as Request & { yunoRoom?: RoomContext }).yunoRoom;
    const targetLib = room?.library ?? library;
    const parsed = ToggleChannelBodySchema.safeParse(req.body);
    if (!parsed.success || !targetLib) {
      res.status(400).json({
        error: { code: 'INVALID_BODY', message: 'Invalid channel payload.' },
      });
      return;
    }
    const result = targetLib.toggleChannel(parsed.data);
    if (room) {
      room.hub.broadcastLibraryUpdate(result.library);
    } else {
      onLibraryUpdated?.(result.library);
    }
    res.json(result);
  });

  app.delete('/api/library/history', requireMobileAuth, (req: Request, res: Response) => {
    const room = (req as Request & { yunoRoom?: RoomContext }).yunoRoom;
    const targetLib = room?.library ?? library;
    const cleared = targetLib?.clearHistory() ?? {
      history: [],
      favorites: [],
      channels: [],
    };
    if (room) {
      room.hub.broadcastLibraryUpdate(cleared);
    } else {
      onLibraryUpdated?.(cleared);
    }
    res.json({ library: cleared });
  });

  app.get('/api/media/list', requireMobileAuth, async (_req: Request, res: Response) => {
    if (!localMedia) {
      res.json({ results: [], mediaDir: config.mediaDir });
      return;
    }
    const results = await localMedia.listTracks();
    res.json({ results, mediaDir: localMedia.getMediaDir() });
  });

  app.get('/api/media/stream/:mediaId', async (req: Request, res: Response) => {
    if (!isLoopbackIp(req.socket.remoteAddress)) {
      res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'Local media stream is TV-only.' },
      });
      return;
    }
    if (!localMedia) {
      res.status(404).end();
      return;
    }
    const fileInfo = await localMedia.resolveFile(String(req.params.mediaId ?? ''));
    if (!fileInfo) {
      res.status(404).end();
      return;
    }

    const { filePath, mimeType, size } = fileInfo;
    const range = req.headers.range;
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', mimeType);

    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${size}`).end();
        return;
      }
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
      if (start >= size || start > end || Number.isNaN(start) || Number.isNaN(end)) {
        res.status(416).setHeader('Content-Range', `bytes */${size}`).end();
        return;
      }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
      res.setHeader('Content-Length', String(end - start + 1));
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }

    res.setHeader('Content-Length', String(size));
    fs.createReadStream(filePath).pipe(res);
  });

  // Serve YUNO Screen at /screen
  if (fs.existsSync(config.screenDistDir)) {
    app.use('/screen', express.static(config.screenDistDir));
    app.get('/screen/*', (_req: Request, res: Response) => {
      res.sendFile(path.join(config.screenDistDir, 'index.html'));
    });
  }

  // Serve YUNO Mobile at /
  if (fs.existsSync(config.mobileDistDir)) {
    app.use(express.static(config.mobileDistDir));
    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (
        req.path.startsWith('/api') ||
        req.path.startsWith('/ws') ||
        req.path.startsWith('/screen')
      ) {
        next();
        return;
      }
      res.sendFile(path.join(config.mobileDistDir, 'index.html'));
    });
  }

  return app;
}
