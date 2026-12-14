import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type {
  CoreToMobileMessage,
  LibrarySnapshot,
  PersistedSessionSeed,
  StoredPairedDevice,
  VideoTrack,
} from '@yuno/protocol';
import { loadConfig } from '../src/config.js';
import { createHttpApp } from '../src/http/server.js';
import { PairingService } from '../src/pairing/pairingService.js';
import { LibraryStore } from '../src/state/libraryStore.js';
import { PlaybackEngine } from '../src/state/playbackMachine.js';
import { RoomManager } from '../src/state/roomManager.js';
import { SessionStore } from '../src/state/sessionStore.js';
import { SleepInhibitor } from '../src/system/inhibitor.js';
import { WsHub } from '../src/ws/hub.js';
import { YouTubeClient } from '../src/youtube/client.js';

function makeTrack(id: string, title: string): VideoTrack {
  return {
    videoId: id,
    source: 'youtube',
    title,
    channelTitle: 'Hanova Channel',
    channelId: 'UC_HANOVA_01',
    thumbnailUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    durationSec: 240,
    embeddable: true,
  };
}

async function startRelayServer() {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'yuno-relay-'));
  const config = loadConfig({
    dataDir: tmpDir,
    youtubeApiKey: null,
    publicUrl: 'https://relay.example.test',
  });
  const store = new SessionStore(tmpDir);
  const library = new LibraryStore(tmpDir);
  const pairing = new PairingService({
    lanUrl: 'https://relay.example.test',
    mdnsUrl: null,
  });
  const engine = new PlaybackEngine({
    deviceName: 'Living Room TV',
    pairing: pairing.getPairingInfo(),
  });
  const inhibitor = new SleepInhibitor();
  const hub = new WsHub({
    engine,
    pairing,
    store,
    inhibitor,
    library,
    allowRemoteScreen: true,
  });
  const rooms = new RoomManager({
    baseDataDir: tmpDir,
    deviceName: 'Living Room TV',
    lanUrl: 'https://relay.example.test',
    mdnsUrl: null,
    inhibitor,
    allowRemoteScreen: true,
    defaultRoom: {
      roomId: 'default',
      engine,
      pairing,
      store,
      library,
      hub,
      tvHomeFeed: [],
      tvRelatedFeed: null,
      lastActivityMs: Date.now(),
    },
  });
  const app = createHttpApp({
    config,
    engine,
    pairing,
    youtube: new YouTubeClient(null),
    library,
    rooms,
  });

  const server = http.createServer(app);
  rooms.attach(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  return {
    port,
    baseUrl,
    rooms,
    close: async () => {
      await rooms.closeAll();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await fs.rm(tmpDir, { recursive: true, force: true });
    },
  };
}

describe('Local device persistence & server-update recovery', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!;
      await fn();
    }
  });

  it('hydrates PlaybackEngine settings and queue without overwriting active playback', () => {
    const t1 = makeTrack('vid_seed_001', 'Seed Track 1');
    const t2 = makeTrack('vid_seed_002', 'Seed Track 2');
    const now = 10_000_000;

    const engine = new PlaybackEngine({
      deviceName: 'TV',
      pairing: {
        code: 'ABC123',
        expiresAtMs: now + 60_000,
        lanUrl: 'http://127.0.0.1:7420',
        mdnsUrl: null,
      },
      now: () => now,
    });

    const seed: PersistedSessionSeed = {
      currentItem: {
        queueItemId: 'q-1',
        track: t1,
        addedByDeviceId: 'phone-1',
        addedAtMs: now - 5000,
      },
      positionSec: 48,
      wasPlaying: true,
      volume: 65,
      muted: false,
      playbackRate: 1.25,
      captionsEnabled: true,
      repeatMode: 'one',
      autoplayEnabled: false,
      aspectMode: 'cover',
      queue: [
        {
          queueItemId: 'q-2',
          track: t2,
          addedByDeviceId: 'phone-1',
          addedAtMs: now - 4000,
        },
      ],
      savedAtMs: now - 30_000,
    };

    engine.hydrateFromSeed(seed);
    const hydrated = engine.getState();
    expect(hydrated.playback.currentItem?.track.videoId).toBe(t1.videoId);
    expect(hydrated.playback.positionSec).toBe(48);
    expect(hydrated.playback.volume).toBe(65);
    expect(hydrated.playback.playbackRate).toBe(1.25);
    expect(hydrated.playback.captionsEnabled).toBe(true);
    expect(hydrated.playback.repeatMode).toBe('one');
    expect(hydrated.playback.autoplayEnabled).toBe(false);
    expect(hydrated.playback.aspectMode).toBe('cover');
    expect(hydrated.queue).toHaveLength(1);

    // Subsequent hydrate should NOT overwrite active session
    engine.hydrateFromSeed({
      ...seed,
      currentItem: null,
      volume: 10,
      queue: [],
    });
    expect(engine.getState().playback.currentItem?.track.videoId).toBe(t1.videoId);
    expect(engine.getState().playback.volume).toBe(65);
  });

  it('merges LibraryStore snapshots cleanly and deduplicates entries', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yuno-lib-merge-'));
    cleanups.push(() => fs.rm(dir, { recursive: true, force: true }));

    const lib = new LibraryStore(dir);
    const t1 = makeTrack('vid_hist_001', 'Track 1');
    const t2 = makeTrack('vid_hist_002', 'Track 2');

    lib.recordHistory(t1);
    const merged = lib.mergeSnapshot({
      history: [t1, t2],
      favorites: [t2],
      channels: [
        { channelId: 'UC_1', title: 'Channel 1', followedAtMs: 1000 },
      ],
    });

    expect(merged.history.map((t) => t.videoId)).toEqual([t1.videoId, t2.videoId]);
    expect(merged.favorites.map((t) => t.videoId)).toEqual([t2.videoId]);
    expect(merged.channels).toHaveLength(1);

    await new Promise((r) => setTimeout(r, 40));
    const lib2 = new LibraryStore(dir);
    const loadedSync = lib2.loadSync();
    expect(loadedSync.history).toHaveLength(2);
    expect(loadedSync.favorites).toHaveLength(1);
    expect(loadedSync.channels).toHaveLength(1);
  });

  it('recovers full session, paired devices, and library via TV backup and Mobile resume after server wipe', async () => {
    const tvRoomId = '11111111-2222-4333-8444-555555555555';
    const track1 = makeTrack('dQw4w9WgXcQ', 'Never Gonna Give You Up');
    const track2 = makeTrack('9bZkp7q19f0', 'Queued Track');

    // === PHASE 1: Original server instance ===
    const srv1 = await startRelayServer();
    cleanups.push(srv1.close);

    // TV bootstraps its room
    const boot1Res = await fetch(
      `${srv1.baseUrl}/api/screen/bootstrap?roomId=${tvRoomId}`,
    );
    expect(boot1Res.status).toBe(200);
    const boot1 = (await boot1Res.json()) as {
      roomId: string;
      screenToken: string;
    };
    expect(boot1.roomId).toBe(tvRoomId);

    // Connect TV Screen WS so room is online and can play video
    const screenWs1 = new WebSocket(
      `ws://127.0.0.1:${srv1.port}/ws/screen?token=${boot1.screenToken}&roomId=${tvRoomId}`,
    );
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Screen WS open timeout')), 3000);
      screenWs1.on('message', (raw) => {
        const msg = JSON.parse(raw.toString('utf8')) as {
          type?: string;
          payload?: { state?: { screenConnected?: boolean } };
        };
        if (msg.type === 'screen.state_sync' && msg.payload?.state?.screenConnected) {
          clearTimeout(timer);
          resolve();
        }
      });
    });

    const state1Res = await fetch(
      `${srv1.baseUrl}/api/screen/state?roomId=${tvRoomId}`,
      {
        headers: {
          'x-yuno-room': tvRoomId,
          'x-yuno-screen-token': boot1.screenToken,
        },
      },
    );
    const state1 = (await state1Res.json()) as {
      state: { pairing: { code: string } };
    };

    // Mobile pairs and receives roomId + deviceToken
    const pairRes = await fetch(`${srv1.baseUrl}/api/pair/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pairCode: state1.state.pairing.code,
        deviceName: 'My Phone',
      }),
    });
    expect(pairRes.status).toBe(200);
    const paired = (await pairRes.json()) as {
      roomId: string;
      deviceId: string;
      deviceToken: string;
      deviceName: string;
    };
    expect(paired.roomId).toBe(tvRoomId);

    // Play a track, queue another, favorite it, follow channel
    await fetch(`${srv1.baseUrl}/api/screen/command?roomId=${tvRoomId}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-yuno-room': tvRoomId,
        'x-yuno-screen-token': boot1.screenToken,
      },
      body: JSON.stringify({ type: 'cmd.play_now', payload: { track: track1 } }),
    });
    await fetch(`${srv1.baseUrl}/api/screen/command?roomId=${tvRoomId}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-yuno-room': tvRoomId,
        'x-yuno-screen-token': boot1.screenToken,
      },
      body: JSON.stringify({
        type: 'cmd.queue_add',
        payload: { track: track2, position: 'end' },
      }),
    });
    await fetch(`${srv1.baseUrl}/api/library/favorites/toggle`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${paired.deviceToken}`,
      },
      body: JSON.stringify(track1),
    });
    await fetch(`${srv1.baseUrl}/api/library/channels/toggle`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${paired.deviceToken}`,
      },
      body: JSON.stringify({ channelId: 'UC_HANOVA_01', title: 'Hanova Channel' }),
    });

    // TV pulls local backup before server restart
    const backupRes = await fetch(
      `${srv1.baseUrl}/api/screen/backup?roomId=${tvRoomId}`,
      {
        headers: {
          'x-yuno-room': tvRoomId,
          'x-yuno-screen-token': boot1.screenToken,
        },
      },
    );
    expect(backupRes.status).toBe(200);
    const tvLocalBackup = (await backupRes.json()) as {
      session: PersistedSessionSeed;
      library: LibrarySnapshot;
      pairedDevices: StoredPairedDevice[];
    };
    expect(tvLocalBackup.pairedDevices).toHaveLength(1);
    expect(tvLocalBackup.library.history).toHaveLength(1);
    expect(tvLocalBackup.library.favorites).toHaveLength(1);
    expect(tvLocalBackup.library.channels).toHaveLength(1);
    expect(tvLocalBackup.session.queue).toHaveLength(1);

    // Tear down original server completely (simulates Render deploy wiping disk/memory)
    screenWs1.close();
    await srv1.close();

    // === PHASE 2: Fresh server — TV reconnects first and restores backup ===
    const srv2 = await startRelayServer();
    cleanups.push(srv2.close);

    const boot2Res = await fetch(
      `${srv2.baseUrl}/api/screen/bootstrap?roomId=${tvRoomId}`,
    );
    const boot2 = (await boot2Res.json()) as { screenToken: string };

    const restoreRes = await fetch(
      `${srv2.baseUrl}/api/screen/restore?roomId=${tvRoomId}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-yuno-room': tvRoomId,
          'x-yuno-screen-token': boot2.screenToken,
        },
        body: JSON.stringify({
          session: tvLocalBackup.session,
          library: tvLocalBackup.library,
          pairedDevices: tvLocalBackup.pairedDevices,
        }),
      },
    );
    expect(restoreRes.status).toBe(200);

    // Existing Mobile deviceToken works IMMEDIATELY without re-pairing!
    const mobileSessionRes = await fetch(`${srv2.baseUrl}/api/session`, {
      headers: { Authorization: `Bearer ${paired.deviceToken}` },
    });
    expect(mobileSessionRes.status).toBe(200);
    const mobileSession = (await mobileSessionRes.json()) as {
      roomId: string;
      state: {
        playback: { currentItem: { track: VideoTrack } | null };
        queue: Array<{ track: VideoTrack }>;
      };
    };
    expect(mobileSession.roomId).toBe(tvRoomId);
    expect(mobileSession.state.playback.currentItem?.track.videoId).toBe(track1.videoId);
    expect(mobileSession.state.queue[0]?.track.videoId).toBe(track2.videoId);

    const mobileLibRes = await fetch(`${srv2.baseUrl}/api/library`, {
      headers: { Authorization: `Bearer ${paired.deviceToken}` },
    });
    const mobileLib = (await mobileLibRes.json()) as LibrarySnapshot;
    expect(mobileLib.history.map((t) => t.videoId)).toEqual([track1.videoId]);
    expect(mobileLib.favorites.map((t) => t.videoId)).toEqual([track1.videoId]);
    expect(mobileLib.channels).toHaveLength(1);

    await srv2.close();

    // === PHASE 3: Another fresh server — Mobile reconnects BEFORE TV ===
    const srv3 = await startRelayServer();
    cleanups.push(srv3.close);

    // Mobile initially gets 401 on fresh server
    const initial401 = await fetch(`${srv3.baseUrl}/api/session`, {
      headers: { Authorization: `Bearer ${paired.deviceToken}` },
    });
    expect(initial401.status).toBe(401);

    // Mobile resumes using its locally stored roomId + token + session + library
    const resumeRes = await fetch(`${srv3.baseUrl}/api/pair/resume`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomId: paired.roomId,
        deviceId: paired.deviceId,
        deviceToken: paired.deviceToken,
        deviceName: paired.deviceName,
        session: tvLocalBackup.session,
        library: tvLocalBackup.library,
      }),
    });
    expect(resumeRes.status).toBe(200);
    const resumedBody = (await resumeRes.json()) as {
      ok: boolean;
      restored: boolean;
      library: LibrarySnapshot;
    };
    expect(resumedBody.ok).toBe(true);
    expect(resumedBody.restored).toBe(true);
    expect(resumedBody.library.history).toHaveLength(1);

    // Mobile WS connects immediately after resume
    const mobileWs = new WebSocket(
      `ws://127.0.0.1:${srv3.port}/ws/mobile?token=${paired.deviceToken}`,
    );
    cleanups.push(async () => mobileWs.close());
    const snap = await new Promise<CoreToMobileMessage>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WS snapshot timeout')), 3000);
      mobileWs.on('message', (raw) => {
        const msg = JSON.parse(raw.toString('utf8')) as CoreToMobileMessage;
        if (msg.type === 'session.snapshot') {
          clearTimeout(timer);
          resolve(msg);
        }
      });
    });
    expect(snap.type).toBe('session.snapshot');
    if (snap.type === 'session.snapshot') {
      expect(snap.payload.state.playback.currentItem?.track.videoId).toBe(track1.videoId);
      expect(snap.payload.state.queue).toHaveLength(1);
    }

    // Explicit disconnect revokes the device -> resume MUST be rejected with 401
    const discRes = await fetch(`${srv3.baseUrl}/api/pair/disconnect`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${paired.deviceToken}` },
    });
    expect(discRes.status).toBe(200);

    const revokedResume = await fetch(`${srv3.baseUrl}/api/pair/resume`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomId: paired.roomId,
        deviceId: paired.deviceId,
        deviceToken: paired.deviceToken,
        deviceName: paired.deviceName,
      }),
    });
    expect(revokedResume.status).toBe(401);
  });
});
