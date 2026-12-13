export type PlayerNativeState = -1 | 0 | 1 | 2 | 3 | 5;

export interface AdapterCallbacks {
  onReady: (info: { viewport: { width: number; height: number } }) => void;
  onStateChange: (event: {
    ytState: PlayerNativeState;
    videoId: string | null;
    positionSec: number;
    durationSec: number | null;
  }) => void;
  onTelemetry: (data: {
    videoId: string | null;
    positionSec: number;
    durationSec: number | null;
    volume: number;
    muted: boolean;
  }) => void;
  onError: (err: { videoId: string | null; ytErrorCode: number }) => void;
  onAutoplayMuted?: () => void;
}

export interface LoadRequest {
  videoId: string;
  source?: 'youtube' | 'local';
  mediaUrl?: string;
  startSec: number;
  autoplay: boolean;
  volume: number;
  muted: boolean;
}

export interface PlaybackAdapter {
  mount(container: HTMLElement, callbacks: AdapterCallbacks): Promise<void>;
  load(request: LoadRequest): void;
  play(): void;
  pause(): void;
  seek(positionSec: number): void;
  setVolume(volume: number, muted: boolean): void;
  setPlaybackRate?(rate: number): void;
  setCaptions?(enabled: boolean): void;
  setAspectMode?(mode: 'contain' | 'cover'): void;
  seekLive?(): void;
  unmuteFromUserGesture?(volume: number): void;
  stop(): void;
  destroy(): void;
}
