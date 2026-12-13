import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  LibrarySnapshot,
  SubscribedChannel,
  VideoTrack,
} from '@yuno/protocol';

const MAX_HISTORY = 50;
const MAX_FAVORITES = 100;

export class LibraryStore {
  private filePath: string;
  private writeChain: Promise<void> = Promise.resolve();
  private data: LibrarySnapshot = {
    history: [],
    favorites: [],
    channels: [],
  };

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'library.json');
  }

  public async load(): Promise<LibrarySnapshot> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<LibrarySnapshot>;
      this.data = {
        history: Array.isArray(parsed.history) ? parsed.history : [],
        favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
        channels: Array.isArray(parsed.channels) ? parsed.channels : [],
      };
    } catch {
      this.data = { history: [], favorites: [], channels: [] };
    }
    return this.getSnapshot();
  }

  public getSnapshot(): LibrarySnapshot {
    return {
      history: [...this.data.history],
      favorites: [...this.data.favorites],
      channels: [...this.data.channels],
    };
  }

  public recordHistory(track: VideoTrack): LibrarySnapshot {
    this.data.history = [
      track,
      ...this.data.history.filter((t) => t.videoId !== track.videoId),
    ].slice(0, MAX_HISTORY);
    void this.save();
    return this.getSnapshot();
  }

  public clearHistory(): LibrarySnapshot {
    this.data.history = [];
    void this.save();
    return this.getSnapshot();
  }

  public toggleFavorite(track: VideoTrack): {
    favorited: boolean;
    library: LibrarySnapshot;
  } {
    const exists = this.data.favorites.some((t) => t.videoId === track.videoId);
    if (exists) {
      this.data.favorites = this.data.favorites.filter(
        (t) => t.videoId !== track.videoId,
      );
    } else {
      this.data.favorites = [track, ...this.data.favorites].slice(
        0,
        MAX_FAVORITES,
      );
    }
    void this.save();
    return { favorited: !exists, library: this.getSnapshot() };
  }

  public toggleChannel(channel: {
    channelId: string;
    title: string;
    thumbnailUrl?: string;
  }): {
    following: boolean;
    library: LibrarySnapshot;
  } {
    const exists = this.data.channels.some(
      (c) => c.channelId === channel.channelId,
    );
    if (exists) {
      this.data.channels = this.data.channels.filter(
        (c) => c.channelId !== channel.channelId,
      );
    } else {
      const next: SubscribedChannel = {
        channelId: channel.channelId,
        title: channel.title,
        thumbnailUrl: channel.thumbnailUrl,
        followedAtMs: Date.now(),
      };
      this.data.channels = [next, ...this.data.channels];
    }
    void this.save();
    return { following: !exists, library: this.getSnapshot() };
  }

  private save(): Promise<void> {
    const snapshot = this.getSnapshot();
    this.writeChain = this.writeChain
      .then(async () => {
        const dir = path.dirname(this.filePath);
        await fs.mkdir(dir, { recursive: true });
        const tmpPath = `${this.filePath}.${process.pid}.tmp`;
        await fs.writeFile(tmpPath, JSON.stringify(snapshot, null, 2), 'utf8');
        await fs.rename(tmpPath, this.filePath);
      })
      .catch((err) => {
        console.error('[YUNO Core] Failed to persist library:', err);
      });
    return this.writeChain;
  }
}
