import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  LibrarySnapshot,
  SubscribedChannel,
  VideoTrack,
} from '@yuno/protocol';

const MAX_HISTORY = 100;
const MAX_FAVORITES = 200;

export class LibraryStore {
  private filePath: string;
  private writeChain: Promise<void> = Promise.resolve();
  private saveScheduled = false;
  private data: LibrarySnapshot = {
    history: [],
    favorites: [],
    channels: [],
  };

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'library.json');
  }

  public loadSync(): LibrarySnapshot {
    try {
      const raw = fsSync.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<LibrarySnapshot>;
      this.data = {
        history: Array.isArray(parsed.history) ? parsed.history.slice(0, MAX_HISTORY) : [],
        favorites: Array.isArray(parsed.favorites) ? parsed.favorites.slice(0, MAX_FAVORITES) : [],
        channels: Array.isArray(parsed.channels) ? parsed.channels : [],
      };
    } catch {
      this.data = { history: [], favorites: [], channels: [] };
    }
    return this.getSnapshot();
  }

  public async load(): Promise<LibrarySnapshot> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<LibrarySnapshot>;
      this.data = {
        history: Array.isArray(parsed.history) ? parsed.history.slice(0, MAX_HISTORY) : [],
        favorites: Array.isArray(parsed.favorites) ? parsed.favorites.slice(0, MAX_FAVORITES) : [],
        channels: Array.isArray(parsed.channels) ? parsed.channels : [],
      };
    } catch {
      this.data = { history: [], favorites: [], channels: [] };
    }
    return this.getSnapshot();
  }

  public isEmpty(): boolean {
    return (
      this.data.history.length === 0 &&
      this.data.favorites.length === 0 &&
      this.data.channels.length === 0
    );
  }

  public getSnapshot(): LibrarySnapshot {
    return {
      history: [...this.data.history],
      favorites: [...this.data.favorites],
      channels: [...this.data.channels],
    };
  }

  public mergeSnapshot(incoming: Partial<LibrarySnapshot>): LibrarySnapshot {
    let changed = false;

    if (Array.isArray(incoming.history) && incoming.history.length > 0) {
      const seen = new Set(this.data.history.map((t) => t.videoId));
      const mergedHistory = [...this.data.history];
      for (const track of incoming.history) {
        if (track && typeof track.videoId === 'string' && !seen.has(track.videoId)) {
          seen.add(track.videoId);
          mergedHistory.push(track);
          changed = true;
        }
      }
      this.data.history = mergedHistory.slice(0, MAX_HISTORY);
    }

    if (Array.isArray(incoming.favorites) && incoming.favorites.length > 0) {
      const seen = new Set(this.data.favorites.map((t) => t.videoId));
      const mergedFavorites = [...this.data.favorites];
      for (const track of incoming.favorites) {
        if (track && typeof track.videoId === 'string' && !seen.has(track.videoId)) {
          seen.add(track.videoId);
          mergedFavorites.push(track);
          changed = true;
        }
      }
      this.data.favorites = mergedFavorites.slice(0, MAX_FAVORITES);
    }

    if (Array.isArray(incoming.channels) && incoming.channels.length > 0) {
      const byId = new Map<string, SubscribedChannel>();
      for (const ch of this.data.channels) {
        byId.set(ch.channelId, ch);
      }
      for (const ch of incoming.channels) {
        if (!ch || typeof ch.channelId !== 'string') continue;
        const existing = byId.get(ch.channelId);
        if (!existing) {
          byId.set(ch.channelId, ch);
          changed = true;
        } else if (ch.followedAtMs > existing.followedAtMs) {
          byId.set(ch.channelId, ch);
          changed = true;
        }
      }
      this.data.channels = Array.from(byId.values());
    }

    if (changed) {
      void this.save();
    }
    return this.getSnapshot();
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
    if (this.saveScheduled) {
      return this.writeChain;
    }
    this.saveScheduled = true;
    this.writeChain = this.writeChain
      .then(async () => {
        this.saveScheduled = false;
        const snapshot = this.getSnapshot();
        const dir = path.dirname(this.filePath);
        await fs.mkdir(dir, { recursive: true });
        const tmpPath = `${this.filePath}.${process.pid}.tmp`;
        await fs.writeFile(tmpPath, JSON.stringify(snapshot, null, 2), 'utf8');
        await fs.rename(tmpPath, this.filePath);
      })
      .catch((err) => {
        this.saveScheduled = false;
        console.error('[YUNO Core] Failed to persist library:', err);
      });
    return this.writeChain;
  }
}
