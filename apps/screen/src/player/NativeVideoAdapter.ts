import type {
  AdapterCallbacks,
  LoadRequest,
  PlaybackAdapter,
} from './PlaybackAdapter';

export class NativeVideoAdapter implements PlaybackAdapter {
  private video: HTMLVideoElement | null = null;
  private callbacks: AdapterCallbacks | null = null;
  private telemetryTimer: number | null = null;
  private activeVideoId: string | null = null;
  private pendingStartSec = 0;

  public async mount(
    container: HTMLElement,
    callbacks: AdapterCallbacks,
  ): Promise<void> {
    this.callbacks = callbacks;
    container.innerHTML = '';

    const video = document.createElement('video');
    video.style.width = '100%';
    video.style.height = '100%';
    video.style.objectFit = 'contain';
    video.style.backgroundColor = '#000000';
    video.playsInline = true;
    video.controls = false;
    video.preload = 'auto';

    video.addEventListener('loadedmetadata', () => {
      if (this.pendingStartSec > 0 && Number.isFinite(video.duration)) {
        video.currentTime = Math.min(this.pendingStartSec, video.duration);
        this.pendingStartSec = 0;
      }
    });

    video.addEventListener('playing', () => {
      callbacks.onStateChange({
        ytState: 1,
        videoId: this.activeVideoId,
        positionSec: this.safeNumber(video.currentTime),
        durationSec: this.safeDuration(video),
      });
    });

    video.addEventListener('pause', () => {
      if (video.ended) return;
      callbacks.onStateChange({
        ytState: 2,
        videoId: this.activeVideoId,
        positionSec: this.safeNumber(video.currentTime),
        durationSec: this.safeDuration(video),
      });
    });

    video.addEventListener('waiting', () => {
      callbacks.onStateChange({
        ytState: 3,
        videoId: this.activeVideoId,
        positionSec: this.safeNumber(video.currentTime),
        durationSec: this.safeDuration(video),
      });
    });

    video.addEventListener('ended', () => {
      callbacks.onStateChange({
        ytState: 0,
        videoId: this.activeVideoId,
        positionSec: this.safeNumber(video.currentTime),
        durationSec: this.safeDuration(video),
      });
    });

    video.addEventListener('error', () => {
      callbacks.onError({
        videoId: this.activeVideoId,
        ytErrorCode: 5,
      });
    });

    container.appendChild(video);
    this.video = video;

    this.telemetryTimer = window.setInterval(() => {
      if (!this.video || this.video.paused || !this.activeVideoId) return;
      callbacks.onTelemetry({
        videoId: this.activeVideoId,
        positionSec: this.safeNumber(this.video.currentTime),
        durationSec: this.safeDuration(this.video),
        volume: Math.round(this.video.volume * 100),
        muted: this.video.muted,
      });
    }, 1000);
  }

  public load(request: LoadRequest): void {
    if (!this.video || !request.mediaUrl) return;
    this.activeVideoId = request.videoId;
    this.pendingStartSec = request.startSec;
    this.setVolume(request.volume, request.muted);

    this.video.src = request.mediaUrl;
    this.video.load();

    if (request.autoplay) {
      this.attemptPlay(request.muted);
    } else {
      this.callbacks?.onStateChange({
        ytState: 5,
        videoId: this.activeVideoId,
        positionSec: request.startSec,
        durationSec: this.safeDuration(this.video),
      });
    }
  }

  public play(): void {
    if (!this.video) return;
    this.attemptPlay(this.video.muted);
  }

  public pause(): void {
    this.video?.pause();
  }

  public seek(positionSec: number): void {
    if (!this.video) return;
    this.video.currentTime = Math.max(0, positionSec);
  }

  public setVolume(volume: number, muted: boolean): void {
    if (!this.video) return;
    this.video.volume = Math.max(0, Math.min(1, volume / 100));
    this.video.muted = muted;
  }

  public setPlaybackRate(rate: number): void {
    if (!this.video) return;
    this.video.playbackRate = rate;
  }

  public setAspectMode(mode: 'contain' | 'cover'): void {
    if (!this.video) return;
    this.video.style.objectFit = mode;
  }

  public unmuteFromUserGesture(volume: number): void {
    if (!this.video) return;
    this.video.muted = false;
    this.video.volume = Math.max(0, Math.min(1, volume / 100));
  }

  public stop(): void {
    this.activeVideoId = null;
    this.pendingStartSec = 0;
    if (!this.video) return;
    this.video.pause();
    this.video.removeAttribute('src');
    this.video.load();
  }

  public destroy(): void {
    if (this.telemetryTimer !== null) {
      window.clearInterval(this.telemetryTimer);
      this.telemetryTimer = null;
    }
    this.stop();
    this.video?.remove();
    this.video = null;
  }

  private attemptPlay(wasMuted: boolean): void {
    if (!this.video) return;
    const p = this.video.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        if (!this.video) return;
        if (!wasMuted) {
          this.video.muted = true;
          void this.video.play().catch(() => {});
          this.callbacks?.onAutoplayMuted?.();
        }
      });
    }
  }

  private safeDuration(video: HTMLVideoElement): number | null {
    return Number.isFinite(video.duration) && video.duration > 0
      ? video.duration
      : null;
  }

  private safeNumber(val: number): number {
    return Number.isFinite(val) && val >= 0 ? val : 0;
  }
}
