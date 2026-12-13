import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { MobileCommand, VideoTrack } from '@yuno/protocol';
import { LocalMediaLibrary } from '../src/media/localMedia.js';
import { LibraryStore } from '../src/state/libraryStore.js';
import { PlaybackEngine } from '../src/state/playbackMachine.js';

describe('LibraryStore, LocalMediaLibrary & local playback', () => {
  const tmpDirs: string[] = [];

  afterEach(async () => {
    while (tmpDirs.length > 0) {
      const d = tmpDirs.pop()!;
      await fs.rm(d, { recursive: true, force: true });
    }
  });

  it('persists history deduplication, favorites, and channels in LibraryStore', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yuno-lib-'));
    tmpDirs.push(dir);

    const store = new LibraryStore(dir);
    await store.load();

    const t1: VideoTrack = {
      videoId: 'vid00000001',
      source: 'youtube',
      title: 'Track 1',
      channelTitle: 'Chan A',
      channelId: 'UC123',
      thumbnailUrl: 'https://i.ytimg.com/vi/vid00000001/hqdefault.jpg',
      durationSec: 120,
      embeddable: true,
    };
    const t2: VideoTrack = {
      videoId: 'vid00000002',
      source: 'youtube',
      title: 'Track 2',
      channelTitle: 'Chan B',
      thumbnailUrl: 'https://i.ytimg.com/vi/vid00000002/hqdefault.jpg',
      durationSec: 90,
      embeddable: true,
    };

    store.recordHistory(t1);
    store.recordHistory(t2);
    store.recordHistory(t1);
    expect(store.getSnapshot().history.map((t) => t.videoId)).toEqual([
      'vid00000001',
      'vid00000002',
    ]);

    const fav1 = store.toggleFavorite(t1);
    expect(fav1.favorited).toBe(true);
    expect(store.getSnapshot().favorites).toHaveLength(1);

    const ch1 = store.toggleChannel({ channelId: 'UC123', title: 'Chan A' });
    expect(ch1.following).toBe(true);
    expect(store.getSnapshot().channels).toHaveLength(1);

    // Reload from disk in a fresh instance
    await new Promise((r) => setTimeout(r, 40));
    const store2 = new LibraryStore(dir);
    const reloaded = await store2.load();
    expect(reloaded.history).toHaveLength(2);
    expect(reloaded.favorites).toHaveLength(1);
    expect(reloaded.channels[0]?.channelId).toBe('UC123');
  });

  it('scans supported local media files and resolves stream safely', async () => {
    const mediaDir = await fs.mkdtemp(path.join(os.tmpdir(), 'yuno-media-'));
    tmpDirs.push(mediaDir);

    await fs.writeFile(path.join(mediaDir, 'My_Demo_Movie.mp4'), 'fake-mp4-data');
    await fs.writeFile(path.join(mediaDir, 'ignore.txt'), 'not media');
    await fs.mkdir(path.join(mediaDir, 'Music'));
    await fs.writeFile(path.join(mediaDir, 'Music', 'track.mp3'), 'fake-mp3');

    const lib = new LocalMediaLibrary(mediaDir);
    const tracks = await lib.listTracks();

    expect(tracks).toHaveLength(2);
    const mp4 = tracks.find((t) => t.title === 'My Demo Movie');
    expect(mp4).toBeDefined();
    expect(mp4?.source).toBe('local');
    expect(mp4?.mediaUrl).toMatch(/^\/api\/media\/stream\//);

    const mediaId = mp4!.videoId.replace(/^local_/, '');
    const resolved = await lib.resolveFile(mediaId);
    expect(resolved?.mimeType).toBe('video/mp4');
    expect(resolved?.size).toBeGreaterThan(0);
  });

  it('dispatches local source and mediaUrl in screen.load and emits startedTrack', () => {
    const engine = new PlaybackEngine({
      deviceName: 'TV',
      pairing: {
        code: 'ABC123',
        expiresAtMs: Date.now() + 60_000,
        lanUrl: 'http://192.168.1.5:7420',
        mdnsUrl: null,
      },
    });
    engine.onScreenConnected();

    const localTrack: VideoTrack = {
      videoId: 'local_abc12345',
      source: 'local',
      mediaUrl: '/api/media/stream/abc12345',
      title: 'Home Clip',
      channelTitle: 'Local Media',
      thumbnailUrl: '',
      durationSec: null,
      embeddable: true,
    };

    const cmd: MobileCommand = {
      v: 1,
      type: 'cmd.play_now',
      messageId: 'm-1',
      commandId: 'c-local-1',
      timestampMs: Date.now(),
      payload: { track: localTrack },
    };

    const res = engine.handleMobileCommand(cmd, 'phone-1');
    expect(res.ok).toBe(true);
    expect(res.effects.startedTrack?.videoId).toBe('local_abc12345');
    const loadDir = res.effects.directives.find((d) => d.type === 'screen.load');
    expect(loadDir?.type).toBe('screen.load');
    if (loadDir?.type === 'screen.load') {
      expect(loadDir.payload.source).toBe('local');
      expect(loadDir.payload.mediaUrl).toBe('/api/media/stream/abc12345');
    }
  });
});
