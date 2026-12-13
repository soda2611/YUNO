import { NativeVideoAdapter } from './NativeVideoAdapter';
import type {
  AdapterCallbacks,
  LoadRequest,
  PlaybackAdapter,
} from './PlaybackAdapter';
import { YouTubeIframeAdapter } from './YouTubeIframeAdapter';

export class CompositePlaybackAdapter implements PlaybackAdapter {
  private youtubeAdapter = new YouTubeIframeAdapter();
  private nativeAdapter = new NativeVideoAdapter();
  private youtubeBox: HTMLDivElement | null = null;
  private nativeBox: HTMLDivElement | null = null;
  private activeSource: 'youtube' | 'local' = 'youtube';

  public async mount(
    container: HTMLElement,
    callbacks: AdapterCallbacks,
  ): Promise<void> {
    container.innerHTML = '';

    const ytBox = document.createElement('div');
    ytBox.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;';
    const localBox = document.createElement('div');
    localBox.style.cssText =
      'position:absolute;inset:0;width:100%;height:100%;display:none;';

    container.appendChild(ytBox);
    container.appendChild(localBox);
    this.youtubeBox = ytBox;
    this.nativeBox = localBox;

    await Promise.all([
      this.youtubeAdapter.mount(ytBox, {
        ...callbacks,
        onStateChange: (ev) => {
          if (this.activeSource === 'youtube') callbacks.onStateChange(ev);
        },
        onTelemetry: (data) => {
          if (this.activeSource === 'youtube') callbacks.onTelemetry(data);
        },
        onError: (err) => {
          if (this.activeSource === 'youtube') callbacks.onError(err);
        },
        onAutoplayMuted: () => {
          if (this.activeSource === 'youtube') callbacks.onAutoplayMuted?.();
        },
      }),
      this.nativeAdapter.mount(localBox, {
        ...callbacks,
        onStateChange: (ev) => {
          if (this.activeSource === 'local') callbacks.onStateChange(ev);
        },
        onTelemetry: (data) => {
          if (this.activeSource === 'local') callbacks.onTelemetry(data);
        },
        onError: (err) => {
          if (this.activeSource === 'local') callbacks.onError(err);
        },
        onAutoplayMuted: () => {
          if (this.activeSource === 'local') callbacks.onAutoplayMuted?.();
        },
      }),
    ]);
  }

  public load(request: LoadRequest): void {
    const nextSource: 'youtube' | 'local' =
      request.source === 'local' ? 'local' : 'youtube';

    if (nextSource !== this.activeSource) {
      this.getActiveAdapter().stop();
      this.activeSource = nextSource;
    }

    if (this.youtubeBox && this.nativeBox) {
      this.youtubeBox.style.display =
        this.activeSource === 'youtube' ? 'block' : 'none';
      this.nativeBox.style.display =
        this.activeSource === 'local' ? 'block' : 'none';
    }

    this.getActiveAdapter().load(request);
  }

  public play(): void {
    this.getActiveAdapter().play();
  }

  public pause(): void {
    this.getActiveAdapter().pause();
  }

  public seek(positionSec: number): void {
    this.getActiveAdapter().seek(positionSec);
  }

  public setVolume(volume: number, muted: boolean): void {
    this.youtubeAdapter.setVolume(volume, muted);
    this.nativeAdapter.setVolume(volume, muted);
  }

  public setPlaybackRate(rate: number): void {
    this.getActiveAdapter().setPlaybackRate?.(rate);
  }

  public setCaptions(enabled: boolean): void {
    this.getActiveAdapter().setCaptions?.(enabled);
  }

  public setAspectMode(mode: 'contain' | 'cover'): void {
    this.nativeAdapter.setAspectMode(mode);
  }

  public seekLive(): void {
    this.getActiveAdapter().seekLive?.();
  }

  public unmuteFromUserGesture(volume: number): void {
    this.getActiveAdapter().unmuteFromUserGesture?.(volume);
  }

  public stop(): void {
    this.youtubeAdapter.stop();
    this.nativeAdapter.stop();
  }

  public destroy(): void {
    this.youtubeAdapter.destroy();
    this.nativeAdapter.destroy();
    this.youtubeBox = null;
    this.nativeBox = null;
  }

  private getActiveAdapter(): PlaybackAdapter {
    return this.activeSource === 'local'
      ? this.nativeAdapter
      : this.youtubeAdapter;
  }
}
