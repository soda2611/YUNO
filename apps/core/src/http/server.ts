import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { MobileCommandSchema, VideoTrackSchema, type VideoTrack } from '@yuno/protocol';
import QRCode from 'qrcode';
import { z } from 'zod';
import type { CoreConfig } from '../config.js';
import type { LocalMediaLibrary } from '../media/localMedia.js';
import type { PairingService } from '../pairing/pairingService.js';
import type { LibraryStore } from '../state/libraryStore.js';
import type { PlaybackEngine, TransitionEffects } from '../state/playbackMachine.js';
import { YouTubeClient, YouTubeServiceError } from '../youtube/client.js';

const PairExchangeBodySchema = z.object({
  pairCode: z.string().min(4).max(16),
  deviceName: z.string().max(40).optional(),
});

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
  onPaired?: () => void;
  onEffects?: (effects: TransitionEffects) => void;
}) {
  const { config, engine, pairing, youtube, library, localMedia, onPaired, onEffects } = options;
  const app = express();
  let tvHomeFeed: VideoTrack[] = [];

  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  // Allow standalone Remote web apps on any origin to connect to TV Core over LAN
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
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
    if (!isLoopbackIp(req.socket.remoteAddress)) {
      res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'Screen bootstrap is local-only.' },
      });
      return;
    }
    res.json({
      screenToken: pairing.getScreenBootstrapToken(),
      sessionId: engine.getState().sessionId,
      deviceName: config.deviceName,
    });
  });

  app.get('/api/screen/state', (req: Request, res: Response) => {
    if (!isLoopbackIp(req.socket.remoteAddress)) {
      res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'Screen state is local-only.' },
      });
      return;
    }
    res.json({ state: engine.getState() });
  });

  app.get('/api/screen/library', (req: Request, res: Response) => {
    if (!isLoopbackIp(req.socket.remoteAddress)) {
      res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'Screen library is local-only.' },
      });
      return;
    }
    res.json(
      library?.getSnapshot() ?? { history: [], favorites: [], channels: [] },
    );
  });

  app.get('/api/screen/qr', async (req: Request, res: Response) => {
    if (!isLoopbackIp(req.socket.remoteAddress)) {
      res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'Screen QR is local-only.' },
      });
      return;
    }
    const { lanUrl, code } = engine.getState().pairing;
    const targetUrl = `${lanUrl}/?pair=${encodeURIComponent(code)}`;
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

  app.post('/api/screen/command', (req: Request, res: Response) => {
    if (!isLoopbackIp(req.socket.remoteAddress)) {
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
    const result = engine.handleMobileCommand(parsed.data, 'tv-screen');
    onEffects?.(result.effects);
    res.json({
      ok: result.ok,
      error: result.error,
      state: engine.getState(),
    });
  });

  app.post('/api/screen/home-feed', (req: Request, res: Response) => {
    if (!isLoopbackIp(req.ip)) {
      res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Localhost only.' } });
      return;
    }
    const parsed = z
      .object({ tracks: z.array(VideoTrackSchema).max(40) })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'INVALID_BODY', message: 'Invalid home feed payload.' },
      });
      return;
    }
    tvHomeFeed = parsed.data.tracks;
    res.json({ ok: true, count: tvHomeFeed.length });
  });

  app.post('/api/pair/exchange', (req: Request, res: Response) => {
    const parsed = PairExchangeBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'INVALID_BODY', message: 'Pairing code is required.' },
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
      deviceId: result.deviceId,
      deviceToken: result.deviceToken,
      deviceName: result.name,
      sessionId: engine.getState().sessionId,
    });
  });

  app.get('/api/session', requireMobileAuth, (_req: Request, res: Response) => {
    res.json({
      state: engine.getState(),
      searchEnabled: youtube.isSearchEnabled(),
    });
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
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const page = Number(req.query.page ?? 0) || 0;
    if (!category && page === 0 && tvHomeFeed.length > 0) {
      res.json({ results: tvHomeFeed, regionCode: config.regionCode, source: 'tv-youtube' });
      return;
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
    const videoId = typeof req.query.videoId === 'string' ? req.query.videoId : '';
    if (!videoId) {
      res.json({ results: [] });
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

  app.get('/api/library', requireMobileAuth, (_req: Request, res: Response) => {
    res.json(
      library?.getSnapshot() ?? { history: [], favorites: [], channels: [] },
    );
  });

  app.post('/api/library/favorites/toggle', requireMobileAuth, (req: Request, res: Response) => {
    const parsed = VideoTrackSchema.safeParse(req.body);
    if (!parsed.success || !library) {
      res.status(400).json({
        error: { code: 'INVALID_BODY', message: 'Invalid video track.' },
      });
      return;
    }
    res.json(library.toggleFavorite(parsed.data));
  });

  app.post('/api/library/channels/toggle', requireMobileAuth, (req: Request, res: Response) => {
    const parsed = ToggleChannelBodySchema.safeParse(req.body);
    if (!parsed.success || !library) {
      res.status(400).json({
        error: { code: 'INVALID_BODY', message: 'Invalid channel payload.' },
      });
      return;
    }
    res.json(library.toggleChannel(parsed.data));
  });

  app.delete('/api/library/history', requireMobileAuth, (_req: Request, res: Response) => {
    res.json({
      library: library?.clearHistory() ?? { history: [], favorites: [], channels: [] },
    });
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
