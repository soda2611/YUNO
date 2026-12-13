import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { VideoTrack } from '@yuno/protocol';

const MIME_TYPES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
};

const MAX_SCAN_DEPTH = 3;

interface IndexedMedia {
  mediaId: string;
  filePath: string;
  mimeType: string;
  size: number;
  track: VideoTrack;
}

export class LocalMediaLibrary {
  private mediaDir: string;
  private index = new Map<string, IndexedMedia>();

  constructor(mediaDir: string) {
    this.mediaDir = path.resolve(mediaDir);
  }

  public getMediaDir(): string {
    return this.mediaDir;
  }

  public async listTracks(): Promise<VideoTrack[]> {
    this.index.clear();
    await this.scanDirectory(this.mediaDir, 0);
    const tracks = Array.from(this.index.values()).map((entry) => entry.track);
    tracks.sort((a, b) => a.title.localeCompare(b.title));
    return tracks;
  }

  public async resolveFile(mediaId: string): Promise<{
    filePath: string;
    mimeType: string;
    size: number;
  } | null> {
    const cleanId = mediaId.replace(/^local_/, '');
    let entry = this.index.get(cleanId);
    if (!entry) {
      await this.listTracks();
      entry = this.index.get(cleanId);
    }
    if (!entry) return null;

    // Verify resolved path stays inside mediaDir
    const rel = path.relative(this.mediaDir, entry.filePath);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      return null;
    }

    try {
      const stat = await fs.stat(entry.filePath);
      return {
        filePath: entry.filePath,
        mimeType: entry.mimeType,
        size: stat.size,
      };
    } catch {
      return null;
    }
  }

  private async scanDirectory(dir: string, depth: number): Promise<void> {
    if (depth > MAX_SCAN_DEPTH) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const fullPath = path.join(dir, entry.name);

      if (entry.isDirectory()) {
        await this.scanDirectory(fullPath, depth + 1);
        continue;
      }

      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      const mimeType = MIME_TYPES[ext];
      if (!mimeType) continue;

      const relPath = path.relative(this.mediaDir, fullPath);
      const mediaId = createHash('sha256')
        .update(relPath)
        .digest('hex')
        .slice(0, 16);

      let size = 0;
      try {
        const stat = await fs.stat(fullPath);
        size = stat.size;
      } catch {
        continue;
      }

      const folderLabel = path.dirname(relPath);
      const baseTitle = path.basename(entry.name, ext).replace(/[_-]+/g, ' ').trim();

      this.index.set(mediaId, {
        mediaId,
        filePath: fullPath,
        mimeType,
        size,
        track: {
          videoId: `local_${mediaId}`,
          source: 'local',
          mediaUrl: `/api/media/stream/${mediaId}`,
          title: baseTitle || entry.name,
          channelTitle:
            folderLabel && folderLabel !== '.'
              ? `Local · ${folderLabel}`
              : 'Local Media',
          thumbnailUrl: '',
          durationSec: null,
          embeddable: true,
        },
      });
    }
  }
}
