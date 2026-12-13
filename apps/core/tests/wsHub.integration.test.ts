import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { CoreToMobileMessage, CoreToScreenMessage } from '@yuno/protocol';
import { loadConfig } from '../src/config.js';
import { createHttpApp } from '../src/http/server.js';
import { PairingService } from '../src/pairing/pairingService.js';
import { PlaybackEngine } from '../src/state/playbackMachine.js';
import { SessionStore } from '../src/state/sessionStore.js';
import { SleepInhibitor } from '../src/system/inhibitor.js';
import { WsHub } from '../src/ws/hub.js';
import { YouTubeClient } from '../src/youtube/client.js';

function nextJsonMessage<T>(ws: WebSocket, predicate: (m: T) => boolean): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Timed out waiting for WS message'));
    }, 3000);

    const onMsg = (raw: WebSocket.RawData) => {
      const parsed = JSON.parse(raw.toString('utf8')) as T;
      if (predicate(parsed)) {
        cleanup();
        resolve(parsed);
      }
    };

    const cleanup = () => {
      clearTimeout(timer);
      ws.off('message', onMsg);
    };

    ws.on('message', onMsg);
  });
}

describe('YUNO Core HTTP + WebSocket integration', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!;
      await fn();
    }
  });

  it('pairs mobile, deduplicates commands, drives screen, and survives phone disconnect', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'yuno-test-'));
    const config = loadConfig({ dataDir: tmpDir, youtubeApiKey: null });
    const store = new SessionStore(tmpDir);
    const pairing = new PairingService({
      lanUrl: 'http://127.0.0.1:0',
      mdnsUrl: null,
    });
    const engine = new PlaybackEngine({
      deviceName: 'Integration TV',
      pairing: pairing.getPairingInfo(),
    });
    const hub = new WsHub({
      engine,
      pairing,
      store,
      inhibitor: new SleepInhibitor(),
    });
    const app = createHttpApp({
      config,
      engine,
      pairing,
      youtube: new YouTubeClient(null),
      onEffects: (effects) => hub.applyExternalEffects(effects),
    });

    const server = http.createServer(app);
    hub.attach(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    cleanups.push(async () => {
      await hub.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await fs.rm(tmpDir, { recursive: true, force: true });
    });

    // 1. Health & Referrer-Policy header check
    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get('referrer-policy')).toBe(
      'strict-origin-when-cross-origin',
    );

    // 2. Connect Screen via bootstrap token
    const bootRes = await fetch(`${baseUrl}/api/screen/bootstrap`);
    expect(bootRes.status).toBe(200);
    const { screenToken } = (await bootRes.json()) as { screenToken: string };

    const screenWs = new WebSocket(
      `ws://127.0.0.1:${port}/ws/screen?token=${screenToken}`,
    );
    cleanups.push(async () => screenWs.close());
    await nextJsonMessage<CoreToScreenMessage>(
      screenWs,
      (m) => m.type === 'screen.state_sync' && m.payload.state.screenConnected,
    );

    // 3. Pair Mobile
    const pairCode = pairing.getPairingInfo().code;
    const pairRes = await fetch(`${baseUrl}/api/pair/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pairCode, deviceName: 'Pixel Test' }),
    });
    expect(pairRes.status).toBe(200);
    const { deviceToken } = (await pairRes.json()) as { deviceToken: string };

    const mobileWs = new WebSocket(
      `ws://127.0.0.1:${port}/ws/mobile?token=${deviceToken}`,
    );
    await nextJsonMessage<CoreToMobileMessage>(
      mobileWs,
      (m) => m.type === 'session.snapshot',
    );

    // 4. Send cmd.play_now + duplicate commandId
    const cmdPayload = {
      v: 1,
      type: 'cmd.play_now',
      messageId: 'm-1',
      commandId: 'dedup-cmd-1',
      timestampMs: Date.now(),
      payload: {
        track: {
          videoId: 'dQw4w9WgXcQ',
          title: 'Test Track',
          channelTitle: 'Test Channel',
          thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
          durationSec: 212,
          embeddable: true,
        },
      },
    };

    const loadPromise = nextJsonMessage<CoreToScreenMessage>(
      screenWs,
      (m) => m.type === 'screen.load',
    );
    const ack1Promise = nextJsonMessage<CoreToMobileMessage>(
      mobileWs,
      (m) => m.type === 'cmd.ack' && m.payload.commandId === 'dedup-cmd-1',
    );
    mobileWs.send(JSON.stringify(cmdPayload));

    const [loadMsg, ack1] = await Promise.all([loadPromise, ack1Promise]);
    expect(loadMsg.type).toBe('screen.load');
    expect(ack1.type === 'cmd.ack' && ack1.payload.ok).toBe(true);

    // Screen reports PLAYING
    screenWs.send(
      JSON.stringify({
        v: 1,
        type: 'screen.player_state',
        messageId: 's-1',
        sessionId: engine.getState().sessionId,
        timestampMs: Date.now(),
        payload: {
          ytState: 1,
          videoId: 'dQw4w9WgXcQ',
          positionSec: 5,
          durationSec: 212,
        },
      }),
    );
    await nextJsonMessage<CoreToMobileMessage>(
      mobileWs,
      (m) =>
        m.type === 'session.snapshot' &&
        m.payload.state.playback.status === 'PLAYING',
    );

    // Duplicate commandId returns ack without issuing a second screen.load
    let extraLoadCount = 0;
    const countHandler = (raw: WebSocket.RawData) => {
      const m = JSON.parse(raw.toString('utf8')) as CoreToScreenMessage;
      if (m.type === 'screen.load') extraLoadCount += 1;
    };
    screenWs.on('message', countHandler);

    const ack2Promise = nextJsonMessage<CoreToMobileMessage>(
      mobileWs,
      (m) => m.type === 'cmd.ack' && m.payload.commandId === 'dedup-cmd-1',
    );
    mobileWs.send(JSON.stringify({ ...cmdPayload, messageId: 'm-2' }));
    const ack2 = await ack2Promise;
    expect(ack2.type === 'cmd.ack' && ack2.payload.ok).toBe(true);
    expect(extraLoadCount).toBe(0);
    screenWs.off('message', countHandler);

    // 5. Phone disconnects -> Core MUST remain PLAYING
    mobileWs.close();
    await new Promise((r) => setTimeout(r, 50));
    expect(engine.getState().playback.status).toBe('PLAYING');

    // 6. Phone reconnects -> receives authoritative snapshot with active track
    const mobileWs2 = new WebSocket(
      `ws://127.0.0.1:${port}/ws/mobile?token=${deviceToken}`,
    );
    cleanups.push(async () => mobileWs2.close());
    const snap = await nextJsonMessage<CoreToMobileMessage>(
      mobileWs2,
      (m) => m.type === 'session.snapshot',
    );
    expect(
      snap.type === 'session.snapshot' &&
        snap.payload.state.playback.currentItem?.track.videoId,
    ).toBe('dQw4w9WgXcQ');

    // 7. TV OS endpoints: QR SVG, library, and loopback command sync to Mobile
    const qrRes = await fetch(`${baseUrl}/api/screen/qr`);
    expect(qrRes.status).toBe(200);
    expect(qrRes.headers.get('content-type')).toContain('image/svg+xml');
    const qrText = await qrRes.text();
    expect(qrText).toContain('<svg');

    const pauseSnapPromise = nextJsonMessage<CoreToMobileMessage>(
      mobileWs2,
      (m) =>
        m.type === 'session.snapshot' &&
        m.payload.state.playback.status === 'PAUSED',
    );
    const tvCmdRes = await fetch(`${baseUrl}/api/screen/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'cmd.pause', payload: {} }),
    });
    expect(tvCmdRes.status).toBe(200);
    await pauseSnapPromise;
  });
});
