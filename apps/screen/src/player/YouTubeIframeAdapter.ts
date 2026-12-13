import type {
  AdapterCallbacks,
  LoadRequest,
  PlaybackAdapter,
  PlayerNativeState,
} from './PlaybackAdapter';

interface YTPlayerInstance {
  loadVideoById(opts: { videoId: string; startSeconds?: number }): void;
  cueVideoById(opts: { videoId: string; startSeconds?: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  setVolume(volume: number): void;
  mute(): void;
  unMute(): void;
  isMuted(): boolean;
  getVolume(): number;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  getVideoData(): { video_id?: string };
  setPlaybackRate?(rate: number): void;
  loadModule?(moduleName: string): void;
  unloadModule?(moduleName: string): void;
  getIframe(): HTMLIFrameElement;
  stopVideo(): void;
  destroy(): void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        options: Record<string, unknown>,
      ) => YTPlayerInstance;
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiLoadPromise: Promise<void> | null = null;

function ensureYouTubeApi(): Promise<void> {
  if (window.YT?.Player) return Promise.resolve();
  if (apiLoadPromise) return apiLoadPromise;

  apiLoadPromise = new Promise<void>((resolve) => {
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevCallback?.();
      resolve();
    };

    if (!document.querySelector('script[data-yuno-yt-api]')) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.dataset.yunoYtApi = 'true';
      document.head.appendChild(script);
    }
  });

  return apiLoadPromise;
}

export class YouTubeIframeAdapter implements PlaybackAdapter {
  private player: YTPlayerInstance | null = null;
  private ready = false;
  private pendingLoad: LoadRequest | null = null;
  private telemetryTimer: number | null = null;
  private autoplayWatchdog: number | null = null;
  private callbacks: AdapterCallbacks | null = null;
  private activeVideoId: string | null = null;

  public async mount(
    container: HTMLElement,
    callbacks: AdapterCallbacks,
  ): Promise<void> {
    this.callbacks = callbacks;
    await ensureYouTubeApi();

    if (!window.YT?.Player) return;

    const hostEl = document.createElement('div');
    hostEl.style.width = '100%';
    hostEl.style.height = '100%';
    container.innerHTML = '';
    container.appendChild(hostEl);

    this.player = new window.YT.Player(hostEl, {
      width: '100%',
      height: '100%',
      playerVars: {
        autoplay: 1,
        controls: 0,
        cc_load_policy: 0,
        disablekb: 1,
        fs: 0,
        iv_load_policy: 3,
        rel: 0,
        playsinline: 1,
        enablejsapi: 1,
        origin: window.location.origin,
      },
      events: {
        onReady: () => {
          this.ready = true;
          this.configureIframeAttributes();
          callbacks.onReady({
            viewport: {
              width: window.innerWidth,
              height: window.innerHeight,
            },
          });
          if (this.pendingLoad) {
            const req = this.pendingLoad;
            this.pendingLoad = null;
            this.load(req);
          }
          this.startTelemetry();
        },
        onStateChange: (event: { data: number }) => {
          if (!this.player) return;
          const ytState = event.data as PlayerNativeState;
          if (ytState === 1 || ytState === 3) {
            this.clearAutoplayWatchdog();
          }
          if (ytState === 1 && document.activeElement?.tagName === 'IFRAME') {
            (document.activeElement as HTMLElement).blur();
            window.focus();
          }
          const videoId = this.safeGetVideoId();
          const pos = this.safeNumber(this.player.getCurrentTime());
          const dur = this.safeDuration();
          callbacks.onStateChange({
            ytState,
            videoId,
            positionSec: pos,
            durationSec: dur,
          });
        },
        onError: (event: { data: number }) => {
          this.clearAutoplayWatchdog();
          callbacks.onError({
            videoId: this.safeGetVideoId() ?? this.activeVideoId,
            ytErrorCode: event.data,
          });
        },
      },
    });
    this.configureIframeAttributes();
  }

  public load(request: LoadRequest): void {
    this.activeVideoId = request.videoId;
    this.clearAutoplayWatchdog();
    if (!this.player || !this.ready) {
      this.pendingLoad = request;
      return;
    }

    this.applyVolume(request.volume, request.muted);

    if (request.autoplay) {
      this.player.loadVideoById({
        videoId: request.videoId,
        startSeconds: request.startSec,
      });
      if (!request.muted) {
        this.autoplayWatchdog = window.setTimeout(() => {
          this.autoplayWatchdog = null;
          if (!this.player || !this.ready || this.activeVideoId !== request.videoId) {
            return;
          }
          const st = this.player.getPlayerState();
          if (st !== 1 && st !== 3) {
            this.player.mute();
            this.player.playVideo();
            this.callbacks?.onAutoplayMuted?.();
          }
        }, 2500);
      }
    } else {
      this.player.cueVideoById({
        videoId: request.videoId,
        startSeconds: request.startSec,
      });
    }
  }

  public play(): void {
    if (!this.player || !this.ready) return;
    this.player.playVideo();
  }

  public pause(): void {
    if (!this.player || !this.ready) return;
    this.player.pauseVideo();
  }

  public seek(positionSec: number): void {
    if (!this.player || !this.ready) return;
    this.player.seekTo(positionSec, true);
  }

  public setVolume(volume: number, muted: boolean): void {
    if (!this.player || !this.ready) return;
    this.applyVolume(volume, muted);
  }

  public setPlaybackRate(rate: number): void {
    if (!this.player || !this.ready) return;
    this.player.setPlaybackRate?.(rate);
  }

  public setCaptions(enabled: boolean): void {
    if (!this.player || !this.ready) return;
    if (enabled) {
      this.player.loadModule?.('captions');
    } else {
      this.player.unloadModule?.('captions');
    }
  }

  public seekLive(): void {
    if (!this.player || !this.ready) return;
    const dur = this.safeDuration();
    if (dur !== null) {
      this.player.seekTo(dur, true);
    }
    this.player.playVideo();
  }

  public unmuteFromUserGesture(volume: number): void {
    if (!this.player || !this.ready) return;
    this.player.unMute();
    this.player.setVolume(volume);
  }

  public stop(): void {
    this.clearAutoplayWatchdog();
    this.activeVideoId = null;
    this.pendingLoad = null;
    if (!this.player || !this.ready) return;
    try {
      this.player.stopVideo();
    } catch {
      // ignore if nothing loaded
    }
  }

  public destroy(): void {
    this.clearAutoplayWatchdog();
    if (this.telemetryTimer !== null) {
      window.clearInterval(this.telemetryTimer);
      this.telemetryTimer = null;
    }
    this.ready = false;
    this.pendingLoad = null;
    this.player?.destroy();
    this.player = null;
  }

  private clearAutoplayWatchdog(): void {
    if (this.autoplayWatchdog !== null) {
      window.clearTimeout(this.autoplayWatchdog);
      this.autoplayWatchdog = null;
    }
  }

  private configureIframeAttributes(): void {
    try {
      const iframe = this.player?.getIframe();
      if (!iframe) return;
      iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
      iframe.setAttribute('tabindex', '-1');
      iframe.setAttribute(
        'allow',
        'autoplay; encrypted-media; picture-in-picture',
      );
      iframe.style.width = '100%';
      iframe.style.height = '100%';
      iframe.style.border = '0';
    } catch {
      // ignore
    }
  }

  private applyVolume(volume: number, muted: boolean): void {
    if (!this.player) return;
    this.player.setVolume(volume);
    if (muted) {
      this.player.mute();
    } else {
      this.player.unMute();
    }
  }

  private startTelemetry(): void {
    if (this.telemetryTimer !== null) {
      window.clearInterval(this.telemetryTimer);
    }
    this.telemetryTimer = window.setInterval(() => {
      if (!this.player || !this.ready || !this.callbacks) return;
      if (this.player.getPlayerState() !== 1) return;
      this.callbacks.onTelemetry({
        videoId: this.safeGetVideoId(),
        positionSec: this.safeNumber(this.player.getCurrentTime()),
        durationSec: this.safeDuration(),
        volume: this.safeNumber(this.player.getVolume(), 80),
        muted: Boolean(this.player.isMuted()),
      });
    }, 1000);
  }

  private safeGetVideoId(): string | null {
    try {
      const id = this.player?.getVideoData?.()?.video_id;
      return id && id.length > 0 ? id : null;
    } catch {
      return null;
    }
  }

  private safeDuration(): number | null {
    try {
      const d = this.player?.getDuration?.();
      return typeof d === 'number' && Number.isFinite(d) && d > 0 ? d : null;
    } catch {
      return null;
    }
  }

  private safeNumber(val: number | undefined, fallback = 0): number {
    return typeof val === 'number' && Number.isFinite(val) && val >= 0
      ? val
      : fallback;
  }
}
