import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import type { ConnectedDevice, PairingInfo } from '@yuno/protocol';
import type { StoredPairedDevice } from '../state/sessionStore.js';

const PAIRING_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const PAIRING_TTL_MS = 24 * 60 * 60 * 1000;

export class PairingService {
  private devicesByToken = new Map<string, StoredPairedDevice>();
  private onlineDeviceIds = new Set<string>();
  private revokedDeviceIds = new Set<string>();
  private screenBootstrapToken: string;
  private pairingCode: string;
  private pairingExpiresAtMs: number;
  private lanUrl: string;
  private mdnsUrl: string | null;

  constructor(options: {
    lanUrl: string;
    mdnsUrl: string | null;
    initialDevices?: StoredPairedDevice[];
  }) {
    this.lanUrl = options.lanUrl;
    this.mdnsUrl = options.mdnsUrl;
    this.screenBootstrapToken = randomBytes(24).toString('hex');
    this.pairingCode = this.generateCode();
    this.pairingExpiresAtMs = Date.now() + PAIRING_TTL_MS;

    for (const dev of options.initialDevices ?? []) {
      this.devicesByToken.set(dev.deviceToken, { ...dev });
    }
  }

  public getScreenBootstrapToken(): string {
    return this.screenBootstrapToken;
  }

  public verifyScreenToken(token: string | null): boolean {
    return Boolean(token && token === this.screenBootstrapToken);
  }

  public getPairingInfo(): PairingInfo {
    if (Date.now() > this.pairingExpiresAtMs) {
      this.rotatePairingCode();
    }
    return {
      code: this.pairingCode,
      expiresAtMs: this.pairingExpiresAtMs,
      lanUrl: this.lanUrl,
      mdnsUrl: this.mdnsUrl,
    };
  }

  public updateLanUrl(lanUrl: string): void {
    this.lanUrl = lanUrl;
  }

  public rotatePairingCode(): PairingInfo {
    this.pairingCode = this.generateCode();
    this.pairingExpiresAtMs = Date.now() + PAIRING_TTL_MS;
    return this.getPairingInfo();
  }

  public exchangePairingCode(
    codeInput: string,
    deviceNameInput?: string,
  ): { deviceId: string; deviceToken: string; name: string } | null {
    const normalized = codeInput.trim().toUpperCase().replace(/\s+/g, '');
    if (Date.now() > this.pairingExpiresAtMs) {
      this.rotatePairingCode();
      return null;
    }
    if (normalized !== this.pairingCode) {
      return null;
    }

    const nowMs = Date.now();
    const deviceId = randomUUID();
    const deviceToken = randomBytes(24).toString('hex');
    const name = deviceNameInput?.trim().slice(0, 40) || 'Smartphone';

    const record: StoredPairedDevice = {
      deviceId,
      deviceToken,
      name,
      role: 'controller',
      createdAtMs: nowMs,
      lastSeenMs: nowMs,
    };
    this.devicesByToken.set(deviceToken, record);
    return { deviceId, deviceToken, name };
  }

  public authenticateMobileToken(token: string | null | undefined): StoredPairedDevice | null {
    if (!token) return null;
    const device = this.devicesByToken.get(token);
    if (!device) return null;
    device.lastSeenMs = Date.now();
    return device;
  }

  public removeDeviceByToken(token: string): StoredPairedDevice | null {
    const dev = this.devicesByToken.get(token) ?? null;
    if (!dev) return null;
    this.devicesByToken.delete(token);
    this.onlineDeviceIds.delete(dev.deviceId);
    this.revokedDeviceIds.add(dev.deviceId);
    return dev;
  }

  public isDeviceRevoked(deviceId: string): boolean {
    return this.revokedDeviceIds.has(deviceId);
  }

  public restoreDevices(devices: StoredPairedDevice[]): number {
    let added = 0;
    for (const dev of devices) {
      if (!dev.deviceToken || !dev.deviceId) continue;
      if (this.revokedDeviceIds.has(dev.deviceId)) continue;
      if (this.devicesByToken.has(dev.deviceToken)) continue;
      this.devicesByToken.set(dev.deviceToken, { ...dev });
      added += 1;
    }
    return added;
  }

  public resumeDevice(input: {
    deviceId: string;
    deviceToken: string;
    name?: string;
  }): StoredPairedDevice | null {
    if (this.revokedDeviceIds.has(input.deviceId)) {
      return null;
    }
    const existing = this.devicesByToken.get(input.deviceToken);
    if (existing) {
      existing.lastSeenMs = Date.now();
      return existing;
    }
    const nowMs = Date.now();
    const record: StoredPairedDevice = {
      deviceId: input.deviceId,
      deviceToken: input.deviceToken,
      name: input.name?.trim().slice(0, 40) || 'Smartphone',
      role: 'controller',
      createdAtMs: nowMs,
      lastSeenMs: nowMs,
    };
    this.devicesByToken.set(input.deviceToken, record);
    return record;
  }

  public markDeviceOnline(deviceId: string, online: boolean): void {
    if (online) {
      this.onlineDeviceIds.add(deviceId);
    } else {
      this.onlineDeviceIds.delete(deviceId);
    }
    for (const dev of this.devicesByToken.values()) {
      if (dev.deviceId === deviceId) {
        dev.lastSeenMs = Date.now();
      }
    }
  }

  public getConnectedDevicesList(): ConnectedDevice[] {
    return Array.from(this.devicesByToken.values()).map((d) => ({
      deviceId: d.deviceId,
      name: d.name,
      role: d.role,
      connected: this.onlineDeviceIds.has(d.deviceId),
      lastSeenMs: d.lastSeenMs,
    }));
  }

  public exportStoredDevices(): StoredPairedDevice[] {
    return Array.from(this.devicesByToken.values()).map((d) => ({ ...d }));
  }

  private generateCode(): string {
    let out = '';
    for (let i = 0; i < 6; i += 1) {
      out += PAIRING_ALPHABET[randomInt(0, PAIRING_ALPHABET.length)];
    }
    return out;
  }
}
