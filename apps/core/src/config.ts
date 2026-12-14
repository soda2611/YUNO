import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, '../../..');

dotenv.config({ path: path.join(REPO_ROOT, '.env') });

export interface CoreConfig {
  port: number;
  publicUrl: string | null;
  publicRemoteUrl: string | null;
  deviceName: string;
  dataDir: string;
  mediaDir: string;
  regionCode: string;
  youtubeApiKey: string | null;
  ablyApiKey: string | null;
  mobileDistDir: string;
  screenDistDir: string;
}

export function loadConfig(overrides: Partial<CoreConfig> = {}): CoreConfig {
  const portRaw = Number(process.env.PORT ?? process.env.YUNO_PORT ?? 7420);
  const port = Number.isFinite(portRaw) && portRaw > 0 ? portRaw : 7420;
  const publicUrlRaw = process.env.PUBLIC_URL?.trim().replace(/\/+$/, '') || '';
  const publicUrl = publicUrlRaw.length > 0 ? publicUrlRaw : null;
  const publicRemoteRaw = (process.env.PUBLIC_REMOTE_URL?.trim().replace(/\/+$/, '') || '')
    .replace(/\.vercal\.app\b/i, '.vercel.app');
  const publicRemoteUrl = publicRemoteRaw.length > 0 ? publicRemoteRaw : null;
  const dataDirEnv = process.env.YUNO_DATA_DIR?.trim() || './data';
  const dataDir = path.isAbsolute(dataDirEnv)
    ? dataDirEnv
    : path.resolve(REPO_ROOT, dataDirEnv);

  const mediaDirEnv = process.env.YUNO_MEDIA_DIR?.trim() || './media';
  const mediaDir = path.isAbsolute(mediaDirEnv)
    ? mediaDirEnv
    : path.resolve(REPO_ROOT, mediaDirEnv);

  const regionRaw = process.env.YUNO_REGION?.trim().toUpperCase() || 'VN';
  const regionCode = /^[A-Z]{2}$/.test(regionRaw) ? regionRaw : 'VN';

  const apiKey = process.env.YOUTUBE_API_KEY?.trim();
  const ablyKey = process.env.ABLY_API_KEY?.trim();

  return {
    port,
    publicUrl,
    publicRemoteUrl,
    deviceName: process.env.YUNO_DEVICE_NAME?.trim() || 'Living Room TV',
    dataDir,
    mediaDir,
    regionCode,
    youtubeApiKey: apiKey && apiKey.length > 0 ? apiKey : null,
    ablyApiKey: ablyKey && ablyKey.length > 0 ? ablyKey : null,
    mobileDistDir: path.resolve(REPO_ROOT, 'apps/mobile/dist'),
    screenDistDir: path.resolve(REPO_ROOT, 'apps/screen/dist'),
    ...overrides,
  };
}

/**
 * Picks the most likely LAN IPv4 address for phones on the same Wi-Fi/Ethernet.
 * Prefers private RFC1918 addresses on non-virtual adapters.
 */
export function detectLanIp(): string {
  const interfaces = os.networkInterfaces();
  const candidates: Array<{ address: string; score: number }> = [];

  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!addrs) continue;
    const lower = name.toLowerCase();
    const isVirtual =
      lower.includes('virtual') ||
      lower.includes('vmware') ||
      lower.includes('vbox') ||
      lower.includes('docker') ||
      lower.includes('veth') ||
      lower.includes('tailscale') ||
      lower.includes('wsl');

    for (const addr of addrs) {
      if (addr.family !== 'IPv4' || addr.internal) continue;
      let score = isVirtual ? 1 : 10;
      if (addr.address.startsWith('192.168.')) score += 5;
      else if (addr.address.startsWith('10.')) score += 3;
      else if (addr.address.startsWith('172.')) score += 2;
      candidates.push({ address: addr.address, score });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.address ?? '127.0.0.1';
}
