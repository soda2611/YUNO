import { createHmac, randomBytes } from 'node:crypto';

export interface AblyTokenRequestPayload {
  keyName: string;
  ttl: number;
  timestamp: number;
  capability: string;
  nonce: string;
  mac: string;
}

export function getRoomAblyChannel(roomId: string): string {
  const safeRoom = roomId.replace(/[^a-zA-Z0-9_-]/g, '') || 'default';
  return `yuno:room:${safeRoom}`;
}

export function mintAblyTokenRequest(
  apiKey: string,
  channel: string,
  ttlMs = 3600_000,
): AblyTokenRequestPayload | null {
  const colonIdx = apiKey.indexOf(':');
  if (colonIdx <= 0 || colonIdx === apiKey.length - 1) return null;
  const keyName = apiKey.slice(0, colonIdx).trim();
  const keySecret = apiKey.slice(colonIdx + 1).trim();
  if (!keyName || !keySecret) return null;

  const timestamp = Date.now();
  const nonce = randomBytes(16).toString('hex');
  const capability = JSON.stringify({ [channel]: ['publish', 'subscribe'] });
  const signingString = [keyName, ttlMs, capability, '', timestamp, nonce].join('\n') + '\n';
  const mac = createHmac('sha256', keySecret).update(signingString).digest('base64');

  return {
    keyName,
    ttl: ttlMs,
    timestamp,
    capability,
    nonce,
    mac,
  };
}
