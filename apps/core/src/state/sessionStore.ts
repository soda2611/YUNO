import fs from 'node:fs/promises';
import path from 'node:path';
import type { PersistedSessionSeed } from './playbackMachine.js';

export interface StoredPairedDevice {
  deviceId: string;
  deviceToken: string;
  name: string;
  role: 'controller' | 'guest';
  createdAtMs: number;
  lastSeenMs: number;
}

export interface StoredFileData {
  sessionId: string;
  session: PersistedSessionSeed;
  pairedDevices: StoredPairedDevice[];
}

export class SessionStore {
  private filePath: string;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'session.json');
  }

  public async load(): Promise<StoredFileData | null> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as StoredFileData;
      if (!parsed || typeof parsed.sessionId !== 'string') return null;
      return parsed;
    } catch {
      return null;
    }
  }

  public save(data: StoredFileData): Promise<void> {
    this.writeChain = this.writeChain
      .then(async () => {
        const dir = path.dirname(this.filePath);
        await fs.mkdir(dir, { recursive: true });
        const tmpPath = `${this.filePath}.${process.pid}.tmp`;
        await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
        await fs.rename(tmpPath, this.filePath);
      })
      .catch((err) => {
        console.error('[YUNO Core] Failed to persist session:', err);
      });
    return this.writeChain;
  }
}
