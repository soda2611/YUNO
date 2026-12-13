import { Bonjour, type Service } from 'bonjour-service';

export class MdnsAdvertiser {
  private bonjour: Bonjour | null = null;
  private service: Service | null = null;

  public start(port: number, deviceName: string): string | null {
    try {
      this.bonjour = new Bonjour();
      this.service = this.bonjour.publish({
        name: `YUNO (${deviceName})`,
        type: 'yuno',
        port,
        host: 'yuno.local',
      });
      return `http://yuno.local:${port}`;
    } catch (err) {
      console.warn('[YUNO Core] mDNS advertisement unavailable:', err);
      return null;
    }
  }

  public stop(): void {
    try {
      this.service?.stop?.();
      this.bonjour?.destroy();
    } catch {
      // best effort cleanup
    } finally {
      this.service = null;
      this.bonjour = null;
    }
  }
}
