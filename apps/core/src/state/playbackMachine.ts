import { randomUUID } from 'node:crypto';
import {
  inferGamepadProfileForUrl,
  type ConnectedDevice,
  MobileCommand,
  OverlayPayload,
  PairingInfo,
  PersistedSessionSeed,
  PlaybackStatus,
  QueueItem,
  SessionState,
  ToastPayload,
  TvDisplayMode,
  VideoTrack,
} from '@yuno/protocol';

export type { PersistedSessionSeed };
import {
  addToQueue,
  createQueueItem,
  removeFromQueue,
  reorderQueue,
  takeNextFromQueue,
} from './queueManager.js';

export type ScreenDirective =
  | {
      type: 'screen.load';
      payload: {
        queueItemId: string;
        videoId: string;
        playlistId?: string;
        source?: 'youtube' | 'local';
        mediaUrl?: string;
        startSec: number;
        autoplay: boolean;
        volume: number;
        muted: boolean;
      };
    }
  | { type: 'screen.play'; payload: Record<string, never> }
  | { type: 'screen.pause'; payload: Record<string, never> }
  | { type: 'screen.seek'; payload: { positionSec: number } }
  | { type: 'screen.set_volume'; payload: { volume: number; muted: boolean } }
  | { type: 'screen.stop'; payload: Record<string, never> }
  | { type: 'screen.overlay'; payload: OverlayPayload }
  | { type: 'screen.set_playback_rate'; payload: { rate: number } }
  | { type: 'screen.set_captions'; payload: { enabled: boolean } }
  | { type: 'screen.set_aspect_mode'; payload: { mode: 'contain' | 'cover' } }
  | { type: 'screen.seek_live'; payload: Record<string, never> }
  | { type: 'screen.next'; payload: Record<string, never> }
  | { type: 'screen.previous'; payload: Record<string, never> }
  | { type: 'screen.set_autoplay'; payload: { enabled: boolean } }
  | { type: 'screen.set_sponsor_block'; payload: { enabled: boolean } }
  | { type: 'screen.open_app'; payload: { appId: 'home' | 'youtube' | 'ytmusic' | 'games' | 'web'; url?: string } }
  | { type: 'screen.dpad'; commandId?: string; payload: { key: 'up' | 'down' | 'left' | 'right' | 'enter' | 'back' } }
  | {
      type: 'screen.game_input';
      payload: {
        kind: 'key' | 'pointer_move' | 'pointer_click' | 'smart_action';
        action?: 'down' | 'up' | 'tap';
        key?: string;
        code?: string;
        dx?: number;
        dy?: number;
        button?: 'left' | 'right';
      };
    };

export interface TransitionEffects {
  directives: ScreenDirective[];
  toasts: ToastPayload[];
  broadcastState: boolean;
  persist: boolean;
  startedTrack?: VideoTrack;
  scheduleAutoSkipMs?: number | null;
  scheduleAutoRecoverMs?: number | null;
  scheduleLoadTimeoutMs?: number | null;
  scheduleSleepTimerMs?: number | null;
  cancelPendingTimers?: boolean;
}

const MAX_HISTORY_ITEMS = 20;
const MAX_CONSECUTIVE_ERRORS = 3;
const RECOVERY_MAX_AGE_MS = 10 * 60 * 1000;
const RESTORE_ITEM_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const OVERLAY_HIDE_MS = 3500;

const YT_ERROR_MESSAGES: Record<number, string> = {
  2: 'Invalid YouTube video ID.',
  5: 'HTML5 player error on TV.',
  100: 'Video is private or no longer available.',
  101: 'Video owner disabled playback on external screens.',
  150: 'Video owner disabled playback on external screens.',
  153: 'Player configuration error (missing origin/referrer).',
};

function emptyEffects(): TransitionEffects {
  return {
    directives: [],
    toasts: [],
    broadcastState: false,
    persist: false,
  };
}

export class PlaybackEngine {
  private state: SessionState;
  private history: QueueItem[] = [];
  private consecutiveErrors = 0;
  private statusBeforeDisconnect: PlaybackStatus = 'IDLE';
  private pendingAutoplayOnLoad = true;
  private statusBeforeAd: PlaybackStatus = 'PLAYING';
  private nowFn: () => number;

  constructor(options: {
    sessionId?: string;
    deviceName: string;
    pairing: PairingInfo;
    seed?: PersistedSessionSeed | null;
    connectedDevices?: ConnectedDevice[];
    now?: () => number;
  }) {
    this.nowFn = options.now ?? (() => Date.now());
    const nowMs = this.nowFn();
    const seed = options.seed ?? null;
    const seedAgeMs = seed !== null ? Math.max(0, nowMs - seed.savedAtMs) : Infinity;
    const isFreshSeed =
      seed !== null &&
      seed.currentItem !== null &&
      seedAgeMs <= RECOVERY_MAX_AGE_MS;
    const canRestoreItem =
      seed !== null &&
      seed.currentItem !== null &&
      seedAgeMs <= RESTORE_ITEM_MAX_AGE_MS;

    this.statusBeforeDisconnect = canRestoreItem
      ? isFreshSeed && seed.wasPlaying
        ? 'PLAYING'
        : 'PAUSED'
      : 'IDLE';

    this.state = {
      sessionId: options.sessionId ?? randomUUID(),
      deviceName: options.deviceName,
      stateVersion: 1,
      serverTimeMs: nowMs,
      activeApp: canRestoreItem ? 'youtube' : 'home',
      gamepadProfile: 'dpad',
      tvDisplayMode: 'IDLE',
      screenConnected: false,
      playback: {
        status: 'SCREEN_DISCONNECTED',
        currentItem: canRestoreItem ? seed.currentItem : null,
        positionSec: canRestoreItem ? seed.positionSec : 0,
        durationSec: canRestoreItem ? seed.currentItem?.track.durationSec ?? null : null,
        positionUpdatedAtMs: nowMs,
        volume: seed?.volume ?? 80,
        muted: seed?.muted ?? false,
        playbackRate: seed?.playbackRate ?? 1,
        captionsEnabled: seed?.captionsEnabled ?? false,
        repeatMode: seed?.repeatMode ?? 'off',
        autoplayEnabled: seed?.autoplayEnabled ?? true,
        aspectMode: seed?.aspectMode ?? 'contain',
        sleepTimerMode: 'off',
        sleepTimerEndsAtMs: null,
        sponsorBlockEnabled: seed?.sponsorBlockEnabled ?? true,
        lastError: null,
      },
      queue: seed?.queue ?? [],
      pairing: options.pairing,
      connectedDevices: options.connectedDevices ?? [],
    };
  }

  public getState(): SessionState {
    return {
      ...this.state,
      serverTimeMs: this.nowFn(),
      playback: { ...this.state.playback },
      queue: [...this.state.queue],
      pairing: { ...this.state.pairing },
      connectedDevices: this.state.connectedDevices.map((d) => ({ ...d })),
    };
  }

  public updatePairing(pairing: PairingInfo): TransitionEffects {
    this.state.pairing = pairing;
    this.bumpVersion();
    return { ...emptyEffects(), broadcastState: true };
  }

  public setDevices(devices: ConnectedDevice[]): TransitionEffects {
    this.state.connectedDevices = devices;
    this.bumpVersion();
    return { ...emptyEffects(), broadcastState: true };
  }

  /**
   * Restores session playback & queue from a client-side local backup when the
   * server restarted with an empty room. Never overwrites an active session.
   */
  public hydrateFromSeed(seed: PersistedSessionSeed): TransitionEffects {
    const effects = emptyEffects();
    if (this.state.playback.currentItem !== null || this.state.queue.length > 0) {
      return effects;
    }

    const nowMs = this.nowFn();
    const seedAgeMs = Math.max(0, nowMs - seed.savedAtMs);
    const isFreshSeed =
      seed.currentItem !== null && seedAgeMs <= RECOVERY_MAX_AGE_MS;
    const canRestoreItem =
      seed.currentItem !== null && seedAgeMs <= RESTORE_ITEM_MAX_AGE_MS;

    this.state.playback.volume = seed.volume;
    this.state.playback.muted = seed.muted;
    if (seed.playbackRate !== undefined) {
      this.state.playback.playbackRate = seed.playbackRate;
    }
    if (seed.captionsEnabled !== undefined) {
      this.state.playback.captionsEnabled = seed.captionsEnabled;
    }
    if (seed.repeatMode !== undefined) {
      this.state.playback.repeatMode = seed.repeatMode;
    }
    if (seed.autoplayEnabled !== undefined) {
      this.state.playback.autoplayEnabled = seed.autoplayEnabled;
    }
    if (seed.aspectMode !== undefined) {
      this.state.playback.aspectMode = seed.aspectMode;
    }
    if (seed.sponsorBlockEnabled !== undefined) {
      this.state.playback.sponsorBlockEnabled = seed.sponsorBlockEnabled;
    }
    this.state.queue = [...seed.queue];

    if (canRestoreItem && seed.currentItem) {
      const autoplay = isFreshSeed && seed.wasPlaying;
      this.statusBeforeDisconnect = autoplay ? 'PLAYING' : 'PAUSED';
      if (this.state.screenConnected) {
        this.startLoadingItem(seed.currentItem, seed.positionSec, autoplay, effects);
        // Avoid duplicating history entry on restore
        effects.startedTrack = undefined;
        return effects;
      }
      this.state.playback.currentItem = seed.currentItem;
      this.state.playback.positionSec = seed.positionSec;
      this.state.playback.durationSec = seed.currentItem.track.durationSec ?? null;
      this.state.playback.positionUpdatedAtMs = nowMs;
      this.state.playback.lastError = null;
    }

    this.bumpVersion();
    effects.broadcastState = true;
    effects.persist = true;
    return effects;
  }

  public onScreenConnected(): TransitionEffects {
    const effects = emptyEffects();
    const nowMs = this.nowFn();
    this.state.screenConnected = true;

    const current = this.state.playback.currentItem;
    if (current) {
      const autoplay = this.statusBeforeDisconnect === 'PLAYING' || this.statusBeforeDisconnect === 'BUFFERING' || this.statusBeforeDisconnect === 'LOADING';
      this.pendingAutoplayOnLoad = autoplay;
      this.state.playback.status = 'LOADING';
      this.state.playback.positionUpdatedAtMs = nowMs;
      this.state.playback.lastError = null;
      this.state.tvDisplayMode = 'OVERLAY';
      effects.directives.push({
        type: 'screen.load',
        payload: {
          queueItemId: current.queueItemId,
          videoId: current.track.videoId,
          ...(current.track.playlistId ? { playlistId: current.track.playlistId } : {}),
          source: current.track.source ?? 'youtube',
          mediaUrl: current.track.mediaUrl,
          startSec: this.state.playback.positionSec,
          autoplay,
          volume: this.state.playback.volume,
          muted: this.state.playback.muted,
        },
      });
      effects.directives.push({
        type: 'screen.overlay',
        payload: {
          visible: true,
          reason: 'connection',
          message: autoplay ? 'Resuming playback' : 'Loaded on TV',
          autoHideMs: OVERLAY_HIDE_MS,
        },
      });
      effects.scheduleLoadTimeoutMs = 12_000;
    } else {
      this.state.playback.status = 'IDLE';
      this.state.tvDisplayMode = 'IDLE';
      effects.directives.push({ type: 'screen.stop', payload: {} });
    }

    if (!this.state.playback.sponsorBlockEnabled) {
      effects.directives.push({
        type: 'screen.set_sponsor_block',
        payload: { enabled: false },
      });
    }

    this.bumpVersion();
    effects.broadcastState = true;
    return effects;
  }

  public onScreenDisconnected(): TransitionEffects {
    const effects = emptyEffects();
    if (!this.state.screenConnected && this.state.playback.status === 'SCREEN_DISCONNECTED') {
      return effects;
    }

    const currentStatus = this.state.playback.status;
    if (currentStatus !== 'SCREEN_DISCONNECTED') {
      this.statusBeforeDisconnect =
        currentStatus === 'AD_BREAK' ? 'PLAYING' : currentStatus;
    }

    this.state.screenConnected = false;
    this.state.playback.status = 'SCREEN_DISCONNECTED';
    this.state.tvDisplayMode = 'IDLE';
    this.bumpVersion();
    effects.broadcastState = true;
    effects.persist = true;
    effects.cancelPendingTimers = true;
    return effects;
  }

  public handleMobileCommand(
    command: MobileCommand,
    deviceId: string,
  ): { ok: boolean; error?: { code: string; message: string }; effects: TransitionEffects } {
    const effects = emptyEffects();
    const nowMs = this.nowFn();

    const allowOffline =
      command.type === 'cmd.queue_add' ||
      command.type === 'cmd.queue_remove' ||
      command.type === 'cmd.queue_reorder' ||
      command.type === 'cmd.queue_clear' ||
      command.type === 'cmd.set_volume' ||
      command.type === 'cmd.set_mute' ||
      command.type === 'cmd.set_playback_rate' ||
      command.type === 'cmd.set_captions' ||
      command.type === 'cmd.set_repeat' ||
      command.type === 'cmd.set_aspect_mode' ||
      command.type === 'cmd.open_app';

    if (!this.state.screenConnected && !allowOffline) {
      return {
        ok: false,
        error: { code: 'SCREEN_OFFLINE', message: 'TV display is not connected.' },
        effects,
      };
    }

    switch (command.type) {
      case 'cmd.play_now': {
        this.consecutiveErrors = 0;
        const item = createQueueItem(command.payload.track, deviceId, nowMs);
        this.pushHistory(this.state.playback.currentItem);
        this.startLoadingItem(item, 0, true, effects);
        return { ok: true, effects };
      }

      case 'cmd.queue_add': {
        const item = createQueueItem(command.payload.track, deviceId, nowMs);
        const shouldAutoStart =
          this.state.screenConnected &&
          this.state.playback.currentItem === null &&
          this.state.playback.status === 'IDLE';

        if (shouldAutoStart) {
          this.consecutiveErrors = 0;
          this.startLoadingItem(item, 0, true, effects);
        } else {
          this.state.queue = addToQueue(
            this.state.queue,
            item,
            command.payload.position,
          );
          this.bumpVersion();
          effects.broadcastState = true;
          effects.persist = true;
          effects.toasts.push({
            level: 'info',
            message:
              command.payload.position === 'next'
                ? `Playing next: ${item.track.title}`
                : `Added to queue: ${item.track.title}`,
          });
        }
        return { ok: true, effects };
      }

      case 'cmd.queue_play_item': {
        const { queue, removed } = removeFromQueue(
          this.state.queue,
          command.payload.queueItemId,
        );
        if (!removed) {
          return {
            ok: false,
            error: { code: 'NOT_FOUND', message: 'Queue item not found.' },
            effects,
          };
        }
        this.consecutiveErrors = 0;
        this.state.queue = queue;
        this.pushHistory(this.state.playback.currentItem);
        this.startLoadingItem(removed, 0, true, effects);
        return { ok: true, effects };
      }

      case 'cmd.queue_remove': {
        const { queue, removed } = removeFromQueue(
          this.state.queue,
          command.payload.queueItemId,
        );
        if (!removed) {
          return {
            ok: false,
            error: { code: 'NOT_FOUND', message: 'Queue item not found.' },
            effects,
          };
        }
        this.state.queue = queue;
        this.bumpVersion();
        effects.broadcastState = true;
        effects.persist = true;
        return { ok: true, effects };
      }

      case 'cmd.queue_reorder': {
        this.state.queue = reorderQueue(
          this.state.queue,
          command.payload.queueItemId,
          command.payload.toIndex,
        );
        this.bumpVersion();
        effects.broadcastState = true;
        effects.persist = true;
        return { ok: true, effects };
      }

      case 'cmd.queue_clear': {
        this.state.queue = [];
        this.bumpVersion();
        effects.broadcastState = true;
        effects.persist = true;
        return { ok: true, effects };
      }

      case 'cmd.play': {
        if (!this.state.playback.currentItem) {
          const { item, queue } = takeNextFromQueue(this.state.queue);
          if (!item) {
            return {
              ok: false,
              error: { code: 'NO_ACTIVE_ITEM', message: 'Nothing to play.' },
              effects,
            };
          }
          this.state.queue = queue;
          this.startLoadingItem(item, 0, true, effects);
          return { ok: true, effects };
        }
        if (this.state.playback.status === 'LOADING') {
          this.pendingAutoplayOnLoad = true;
        }
        this.state.playback.status = 'PLAYING';
        this.state.playback.positionUpdatedAtMs = nowMs;
        this.state.tvDisplayMode = 'OVERLAY';
        effects.directives.push({ type: 'screen.play', payload: {} });
        effects.directives.push({
          type: 'screen.overlay',
          payload: {
            visible: true,
            reason: 'command',
            autoHideMs: OVERLAY_HIDE_MS,
          },
        });
        this.bumpVersion();
        effects.broadcastState = true;
        effects.persist = true;
        return { ok: true, effects };
      }

      case 'cmd.pause': {
        if (!this.state.playback.currentItem) {
          return {
            ok: false,
            error: { code: 'NO_ACTIVE_ITEM', message: 'Nothing is playing.' },
            effects,
          };
        }
        if (this.state.playback.status === 'PLAYING') {
          this.state.playback.positionSec = this.estimateCurrentPosition(nowMs);
        }
        this.state.playback.status = 'PAUSED';
        this.state.playback.positionUpdatedAtMs = nowMs;
        this.state.tvDisplayMode = 'OVERLAY';
        effects.directives.push({ type: 'screen.pause', payload: {} });
        effects.directives.push({
          type: 'screen.overlay',
          payload: {
            visible: true,
            reason: 'command',
            autoHideMs: 0,
          },
        });
        this.bumpVersion();
        effects.broadcastState = true;
        effects.persist = true;
        return { ok: true, effects };
      }

      case 'cmd.seek': {
        if (!this.state.playback.currentItem) {
          return {
            ok: false,
            error: { code: 'NO_ACTIVE_ITEM', message: 'Nothing is playing.' },
            effects,
          };
        }
        if (this.state.playback.status === 'AD_BREAK') {
          return {
            ok: false,
            error: {
              code: 'AD_IN_PROGRESS',
              message: 'Cannot seek while a YouTube ad is playing.',
            },
            effects,
          };
        }
        const maxDur = this.state.playback.durationSec;
        const clamped =
          maxDur !== null && maxDur > 0
            ? Math.max(0, Math.min(command.payload.positionSec, maxDur))
            : Math.max(0, command.payload.positionSec);

        this.state.playback.positionSec = clamped;
        this.state.playback.positionUpdatedAtMs = nowMs;
        this.state.tvDisplayMode = 'OVERLAY';
        effects.directives.push({
          type: 'screen.seek',
          payload: { positionSec: clamped },
        });
        effects.directives.push({
          type: 'screen.overlay',
          payload: {
            visible: true,
            reason: 'command',
            autoHideMs: OVERLAY_HIDE_MS,
          },
        });
        this.bumpVersion();
        effects.broadcastState = true;
        effects.persist = true;
        return { ok: true, effects };
      }

      case 'cmd.next': {
        this.consecutiveErrors = 0;
        const { item, queue } = takeNextFromQueue(this.state.queue);
        if (!item) {
          this.state.tvDisplayMode = 'OVERLAY';
          effects.directives.push({
            type: 'screen.next',
            payload: {},
          });
          effects.directives.push({
            type: 'screen.overlay',
            payload: {
              visible: true,
              reason: 'command',
              autoHideMs: OVERLAY_HIDE_MS,
            },
          });
          effects.broadcastState = true;
          return { ok: true, effects };
        }
        this.pushHistory(this.state.playback.currentItem);
        this.state.queue = queue;
        this.startLoadingItem(item, 0, true, effects);
        return { ok: true, effects };
      }

      case 'cmd.previous': {
        if (!this.state.playback.currentItem) {
          const prev = this.history.pop();
          if (!prev) {
            effects.directives.push({
              type: 'screen.previous',
              payload: {},
            });
            return { ok: true, effects };
          }
          this.startLoadingItem(prev, 0, true, effects);
          return { ok: true, effects };
        }

        const currentPos = this.estimateCurrentPosition(nowMs);
        if (this.history.length === 0 && currentPos <= 3) {
          this.state.tvDisplayMode = 'OVERLAY';
          effects.directives.push({
            type: 'screen.previous',
            payload: {},
          });
          effects.directives.push({
            type: 'screen.overlay',
            payload: {
              visible: true,
              reason: 'command',
              autoHideMs: OVERLAY_HIDE_MS,
            },
          });
          effects.broadcastState = true;
          return { ok: true, effects };
        }

        if (currentPos > 3 || this.history.length === 0) {
          this.state.playback.positionSec = 0;
          this.state.playback.positionUpdatedAtMs = nowMs;
          this.state.tvDisplayMode = 'OVERLAY';
          effects.directives.push({
            type: 'screen.seek',
            payload: { positionSec: 0 },
          });
          effects.directives.push({
            type: 'screen.overlay',
            payload: {
              visible: true,
              reason: 'command',
              autoHideMs: OVERLAY_HIDE_MS,
            },
          });
          this.bumpVersion();
          effects.broadcastState = true;
          effects.persist = true;
          return { ok: true, effects };
        }

        const prev = this.history.pop()!;
        this.state.queue = [this.state.playback.currentItem, ...this.state.queue];
        this.startLoadingItem(prev, 0, true, effects);
        return { ok: true, effects };
      }

      case 'cmd.set_volume': {
        const volume = Math.round(Math.max(0, Math.min(100, command.payload.volume)));
        this.state.playback.volume = volume;
        if (volume > 0 && this.state.playback.muted) {
          this.state.playback.muted = false;
        }
        if (this.state.screenConnected) {
          effects.directives.push({
            type: 'screen.set_volume',
            payload: {
              volume: this.state.playback.volume,
              muted: this.state.playback.muted,
            },
          });
          if (this.state.playback.currentItem) {
            this.state.tvDisplayMode = 'OVERLAY';
            effects.directives.push({
              type: 'screen.overlay',
              payload: {
                visible: true,
                reason: 'volume',
                autoHideMs: 2500,
              },
            });
          }
        }
        this.bumpVersion();
        effects.broadcastState = true;
        effects.persist = true;
        return { ok: true, effects };
      }

      case 'cmd.set_mute': {
        this.state.playback.muted = command.payload.muted;
        if (this.state.screenConnected) {
          effects.directives.push({
            type: 'screen.set_volume',
            payload: {
              volume: this.state.playback.volume,
              muted: this.state.playback.muted,
            },
          });
          if (this.state.playback.currentItem) {
            this.state.tvDisplayMode = 'OVERLAY';
            effects.directives.push({
              type: 'screen.overlay',
              payload: {
                visible: true,
                reason: 'volume',
                autoHideMs: 2500,
              },
            });
          }
        }
        this.bumpVersion();
        effects.broadcastState = true;
        effects.persist = true;
        return { ok: true, effects };
      }

      case 'cmd.stop': {
        this.consecutiveErrors = 0;
        this.stopToIdle(effects);
        return { ok: true, effects };
      }

      case 'cmd.ping_overlay': {
        if (this.state.playback.currentItem) {
          this.state.tvDisplayMode = 'OVERLAY';
          effects.directives.push({
            type: 'screen.overlay',
            payload: {
              visible: true,
              reason: 'command',
              autoHideMs: OVERLAY_HIDE_MS,
            },
          });
          this.bumpVersion();
          effects.broadcastState = true;
        }
        return { ok: true, effects };
      }

      case 'cmd.set_playback_rate': {
        const rate = Math.max(0.25, Math.min(2, command.payload.rate));
        this.state.playback.playbackRate = rate;
        if (this.state.screenConnected) {
          effects.directives.push({
            type: 'screen.set_playback_rate',
            payload: { rate },
          });
          if (this.state.playback.currentItem) {
            this.state.tvDisplayMode = 'OVERLAY';
            effects.directives.push({
              type: 'screen.overlay',
              payload: {
                visible: true,
                reason: 'command',
                message: `Speed ${rate}×`,
                autoHideMs: 2500,
              },
            });
          }
        }
        this.bumpVersion();
        effects.broadcastState = true;
        return { ok: true, effects };
      }

      case 'cmd.set_captions': {
        this.state.playback.captionsEnabled = command.payload.enabled;
        if (this.state.screenConnected) {
          effects.directives.push({
            type: 'screen.set_captions',
            payload: { enabled: command.payload.enabled },
          });
          if (this.state.playback.currentItem) {
            this.state.tvDisplayMode = 'OVERLAY';
            effects.directives.push({
              type: 'screen.overlay',
              payload: {
                visible: true,
                reason: 'command',
                message: command.payload.enabled ? 'Subtitles On' : 'Subtitles Off',
                autoHideMs: 2500,
              },
            });
          }
        }
        this.bumpVersion();
        effects.broadcastState = true;
        return { ok: true, effects };
      }

      case 'cmd.set_repeat': {
        this.state.playback.repeatMode = command.payload.mode;
        if (this.state.screenConnected && this.state.playback.currentItem) {
          this.state.tvDisplayMode = 'OVERLAY';
          effects.directives.push({
            type: 'screen.overlay',
            payload: {
              visible: true,
              reason: 'command',
              message:
                command.payload.mode === 'one' ? 'Repeat One' : 'Repeat Off',
              autoHideMs: 2500,
            },
          });
        }
        this.bumpVersion();
        effects.broadcastState = true;
        return { ok: true, effects };
      }

      case 'cmd.set_autoplay': {
        this.state.playback.autoplayEnabled = command.payload.enabled;
        if (this.state.screenConnected) {
          effects.directives.push({
            type: 'screen.set_autoplay',
            payload: { enabled: command.payload.enabled },
          });
          if (this.state.playback.currentItem) {
            this.state.tvDisplayMode = 'OVERLAY';
            effects.directives.push({
              type: 'screen.overlay',
              payload: {
                visible: true,
                reason: 'command',
                message: command.payload.enabled
                  ? 'Autoplay On'
                  : 'Autoplay Off',
                autoHideMs: 2500,
              },
            });
          }
        }
        this.bumpVersion();
        effects.broadcastState = true;
        effects.persist = true;
        return { ok: true, effects };
      }

      case 'cmd.set_aspect_mode': {
        this.state.playback.aspectMode = command.payload.mode;
        if (this.state.screenConnected) {
          effects.directives.push({
            type: 'screen.set_aspect_mode',
            payload: { mode: command.payload.mode },
          });
          if (this.state.playback.currentItem) {
            this.state.tvDisplayMode = 'OVERLAY';
            effects.directives.push({
              type: 'screen.overlay',
              payload: {
                visible: true,
                reason: 'command',
                message:
                  command.payload.mode === 'cover' ? 'Fill Screen' : 'Fit Screen',
                autoHideMs: 2500,
              },
            });
          }
        }
        this.bumpVersion();
        effects.broadcastState = true;
        return { ok: true, effects };
      }

      case 'cmd.seek_live': {
        if (!this.state.playback.currentItem) {
          return {
            ok: false,
            error: { code: 'NO_ACTIVE_ITEM', message: 'Nothing is playing.' },
            effects,
          };
        }
        effects.directives.push({ type: 'screen.seek_live', payload: {} });
        effects.directives.push({
          type: 'screen.overlay',
          payload: {
            visible: true,
            reason: 'command',
            message: 'Jumped to Live',
            autoHideMs: 2500,
          },
        });
        this.bumpVersion();
        effects.broadcastState = true;
        return { ok: true, effects };
      }

      case 'cmd.set_sleep_timer': {
        const { mode, minutes } = command.payload;
        if (mode === 'off') {
          this.state.playback.sleepTimerMode = 'off';
          this.state.playback.sleepTimerEndsAtMs = null;
          effects.scheduleSleepTimerMs = null;
        } else if (mode === 'end_of_video') {
          this.state.playback.sleepTimerMode = 'end_of_video';
          this.state.playback.sleepTimerEndsAtMs = null;
          effects.scheduleSleepTimerMs = null;
        } else {
          const mins = Math.max(1, Math.min(240, Math.round(minutes ?? 30)));
          const durationMs = mins * 60_000;
          this.state.playback.sleepTimerMode = 'duration';
          this.state.playback.sleepTimerEndsAtMs = nowMs + durationMs;
          effects.scheduleSleepTimerMs = durationMs;
        }

        if (this.state.screenConnected && this.state.playback.currentItem) {
          this.state.tvDisplayMode = 'OVERLAY';
          effects.directives.push({
            type: 'screen.overlay',
            payload: {
              visible: true,
              reason: 'command',
              message:
                mode === 'off'
                  ? 'Sleep timer off'
                  : mode === 'end_of_video'
                    ? 'Stopping after this video'
                    : `Sleep timer: ${Math.max(1, Math.min(240, Math.round(minutes ?? 30)))} min`,
              autoHideMs: 2500,
            },
          });
        }
        this.bumpVersion();
        effects.broadcastState = true;
        return { ok: true, effects };
      }

      case 'cmd.set_sponsor_block': {
        this.state.playback.sponsorBlockEnabled = command.payload.enabled;
        if (this.state.screenConnected) {
          effects.directives.push({
            type: 'screen.set_sponsor_block',
            payload: { enabled: command.payload.enabled },
          });
          if (this.state.playback.currentItem) {
            this.state.tvDisplayMode = 'OVERLAY';
            effects.directives.push({
              type: 'screen.overlay',
              payload: {
                visible: true,
                reason: 'command',
                message: command.payload.enabled
                  ? 'Skip Sponsors On'
                  : 'Skip Sponsors Off',
                autoHideMs: 2500,
              },
            });
          }
        }
        this.bumpVersion();
        effects.broadcastState = true;
        effects.persist = true;
        return { ok: true, effects };
      }

      case 'cmd.open_app': {
        const { appId, url } = command.payload;
        if (appId === 'home') {
          this.stopToIdle(effects);
          this.state.activeApp = 'home';
          if (this.state.screenConnected) {
            effects.directives.push({
              type: 'screen.open_app',
              payload: { appId: 'home' },
            });
          }
          this.bumpVersion();
          effects.broadcastState = true;
          return { ok: true, effects };
        }

        if (this.state.playback.currentItem && appId !== 'youtube') {
          this.stopToIdle(effects);
        }
        this.state.activeApp = appId;
        if (appId === 'games') {
          this.state.gamepadProfile =
            url === 'tetris' || url === 'flappy' || url === 'dino'
              ? 'arcade'
              : 'dpad';
        } else if (appId === 'web' && url) {
          this.state.gamepadProfile = inferGamepadProfileForUrl(url);
        }
        if (this.state.screenConnected) {
          effects.directives.push({
            type: 'screen.open_app',
            payload: { appId, ...(url ? { url } : {}) },
          });
        }
        this.bumpVersion();
        effects.broadcastState = true;
        return { ok: true, effects };
      }

      case 'cmd.dpad': {
        if (this.state.screenConnected) {
          effects.directives.push({
            type: 'screen.dpad',
            commandId: command.commandId,
            payload: { key: command.payload.key },
          });
        }
        return { ok: true, effects };
      }
      case 'cmd.set_gamepad_profile': {
        this.state.gamepadProfile = command.payload.profile;
        this.bumpVersion();
        effects.broadcastState = true;
        return { ok: true, effects };
      }
      case 'cmd.game_input': {
        if (this.state.screenConnected) {
          effects.directives.push({
            type: 'screen.game_input',
            payload: command.payload,
          });
        }
        return { ok: true, effects };
      }
    }
  }

  public onScreenPlayerState(payload: {
    ytState: -1 | 0 | 1 | 2 | 3 | 5;
    videoId: string | null;
    positionSec: number;
    durationSec: number | null;
  }): TransitionEffects {
    const effects = emptyEffects();
    const nowMs = this.nowFn();
    const current = this.state.playback.currentItem;

    if (!current || this.state.playback.status === 'IDLE') {
      return effects;
    }

    // Ad break detection: explicit '__ad__' marker from extension, or short ad videoId in IFrame
    const isExplicitAd = payload.videoId === '__ad__';
    const isShortIframeAd = Boolean(
      payload.videoId &&
        payload.videoId !== current.track.videoId &&
        payload.durationSec !== null &&
        payload.durationSec > 0 &&
        payload.durationSec <= 120,
    );

    if (
      (isExplicitAd || isShortIframeAd) &&
      (payload.ytState === 1 || payload.ytState === 3)
    ) {
      if (this.state.playback.status !== 'AD_BREAK') {
        this.statusBeforeAd =
          this.state.playback.status === 'PAUSED' ? 'PAUSED' : 'PLAYING';
        this.state.playback.status = 'AD_BREAK';
        this.state.tvDisplayMode = 'PLAYING';
        effects.cancelPendingTimers = true;
        this.bumpVersion();
        effects.broadcastState = true;
      }
      return effects;
    }

    if (
      this.state.playback.status === 'AD_BREAK' &&
      payload.videoId === current.track.videoId &&
      payload.ytState === 1
    ) {
      this.state.playback.status = 'PLAYING';
      this.state.playback.positionSec = payload.positionSec;
      this.state.playback.durationSec =
        payload.durationSec ?? this.state.playback.durationSec;
      this.state.playback.positionUpdatedAtMs = nowMs;
      this.state.tvDisplayMode = 'PLAYING';
      this.bumpVersion();
      effects.broadcastState = true;
      return effects;
    }

    // Ignore stale events from a previously unloaded video
    if (
      payload.videoId &&
      payload.videoId !== current.track.videoId &&
      payload.ytState !== -1
    ) {
      return effects;
    }

    switch (payload.ytState) {
      case 1: {
        // PLAYING
        this.consecutiveErrors = 0;
        effects.cancelPendingTimers = true;
        this.state.playback.status = 'PLAYING';
        this.state.playback.positionSec = payload.positionSec;
        if (payload.durationSec && payload.durationSec > 0) {
          this.state.playback.durationSec = payload.durationSec;
        }
        this.state.playback.positionUpdatedAtMs = nowMs;
        this.state.playback.lastError = null;
        this.state.tvDisplayMode = 'PLAYING';
        this.bumpVersion();
        effects.broadcastState = true;
        effects.persist = true;
        break;
      }
      case 2: {
        // PAUSED
        if (this.state.playback.status === 'LOADING' && this.pendingAutoplayOnLoad) {
          return effects;
        }
        effects.cancelPendingTimers = true;
        this.state.playback.status = 'PAUSED';
        this.state.playback.positionSec = payload.positionSec;
        if (payload.durationSec && payload.durationSec > 0) {
          this.state.playback.durationSec = payload.durationSec;
        }
        this.state.playback.positionUpdatedAtMs = nowMs;
        this.state.tvDisplayMode = 'OVERLAY';
        effects.directives.push({
          type: 'screen.overlay',
          payload: { visible: true, reason: 'state', autoHideMs: 0 },
        });
        this.bumpVersion();
        effects.broadcastState = true;
        effects.persist = true;
        break;
      }
      case 3: {
        // BUFFERING
        this.state.playback.status = 'BUFFERING';
        this.state.playback.positionSec = payload.positionSec;
        this.state.playback.positionUpdatedAtMs = nowMs;
        this.bumpVersion();
        effects.broadcastState = true;
        break;
      }
      case 0: {
        // ENDED
        if (this.state.playback.status === 'AD_BREAK') {
          // Ad finished; await main content PLAYING event
          return effects;
        }
        effects.cancelPendingTimers = true;
        if (this.state.playback.sleepTimerMode === 'end_of_video') {
          this.state.playback.sleepTimerMode = 'off';
          this.state.playback.sleepTimerEndsAtMs = null;
          this.stopToIdle(effects);
          effects.toasts.push({
            level: 'info',
            message: 'Sleep timer stopped playback.',
          });
          return effects;
        }
        if (this.state.playback.repeatMode === 'one') {
          this.state.playback.status = 'PLAYING';
          this.state.playback.positionSec = 0;
          this.state.playback.positionUpdatedAtMs = nowMs;
          effects.directives.push({
            type: 'screen.seek',
            payload: { positionSec: 0 },
          });
          effects.directives.push({ type: 'screen.play', payload: {} });
          this.bumpVersion();
          effects.broadcastState = true;
          effects.persist = true;
          return effects;
        }
        this.pushHistory(current);
        const { item, queue } = takeNextFromQueue(this.state.queue);
        if (item) {
          this.state.queue = queue;
          this.startLoadingItem(item, 0, true, effects);
        } else if (!this.state.playback.autoplayEnabled) {
          this.state.playback.status = 'PAUSED';
          this.state.playback.positionSec =
            this.state.playback.durationSec ?? payload.positionSec;
          this.state.playback.positionUpdatedAtMs = nowMs;
          this.state.tvDisplayMode = 'OVERLAY';
          effects.directives.push({
            type: 'screen.overlay',
            payload: {
              visible: true,
              reason: 'state',
              message: 'Finished',
              autoHideMs: 0,
            },
          });
          this.bumpVersion();
          effects.broadcastState = true;
          effects.persist = true;
        } else {
          this.stopToIdle(effects);
        }
        break;
      }
      case 5: {
        // CUED
        if (this.state.playback.status === 'LOADING' && !this.pendingAutoplayOnLoad) {
          effects.cancelPendingTimers = true;
          this.state.playback.status = 'PAUSED';
          this.state.playback.positionSec = payload.positionSec;
          this.state.playback.positionUpdatedAtMs = nowMs;
          this.state.tvDisplayMode = 'OVERLAY';
          this.bumpVersion();
          effects.broadcastState = true;
        }
        break;
      }
      default:
        break;
    }

    return effects;
  }

  public onScreenTelemetry(payload: {
    videoId: string | null;
    positionSec: number;
    durationSec: number | null;
    volume: number;
    muted: boolean;
  }): TransitionEffects {
    const effects = emptyEffects();
    const current = this.state.playback.currentItem;
    if (!current) return effects;

    if (payload.videoId && payload.videoId !== current.track.videoId) {
      return effects;
    }

    const nowMs = this.nowFn();
    if (
      (this.state.playback.status === 'LOADING' ||
        this.state.playback.status === 'BUFFERING') &&
      (payload.positionSec > 0 ||
        (payload.durationSec !== null && payload.durationSec > 0))
    ) {
      this.consecutiveErrors = 0;
      effects.cancelPendingTimers = true;
      this.state.playback.status = 'PLAYING';
      this.state.playback.positionSec = payload.positionSec;
      if (payload.durationSec && payload.durationSec > 0) {
        this.state.playback.durationSec = payload.durationSec;
      }
      this.state.playback.positionUpdatedAtMs = nowMs;
      this.state.playback.lastError = null;
      this.state.tvDisplayMode = 'PLAYING';
      this.bumpVersion();
      effects.broadcastState = true;
      effects.persist = true;
      return effects;
    }

    if (this.state.playback.status !== 'PLAYING') {
      return effects;
    }
    const prevPos = this.state.playback.positionSec;
    this.state.playback.positionSec = payload.positionSec;
    if (payload.durationSec && payload.durationSec > 0) {
      this.state.playback.durationSec = payload.durationSec;
    }
    this.state.playback.positionUpdatedAtMs = nowMs;

    // Broadcast when drift >= 1.5s or duration just resolved
    if (Math.abs(payload.positionSec - prevPos) >= 1.5) {
      this.bumpVersion();
      effects.broadcastState = true;
    }
    return effects;
  }

  public onScreenPlayerError(payload: {
    videoId: string | null;
    ytErrorCode: number;
  }): TransitionEffects {
    const effects = emptyEffects();
    const current = this.state.playback.currentItem;
    if (!current) return effects;

    const message =
      YT_ERROR_MESSAGES[payload.ytErrorCode] ??
      `Playback error (code ${payload.ytErrorCode}).`;

    this.consecutiveErrors += 1;
    this.state.playback.status = 'ERROR';
    this.state.playback.lastError = {
      code: `YT_${payload.ytErrorCode}`,
      message,
      videoId: payload.videoId ?? current.track.videoId,
    };
    this.state.tvDisplayMode = 'OVERLAY';
    effects.cancelPendingTimers = true;

    const canAutoSkip =
      this.state.queue.length > 0 &&
      this.consecutiveErrors < MAX_CONSECUTIVE_ERRORS;

    const toastMessage = canAutoSkip
      ? `${message} Skipping to next…`
      : this.state.queue.length > 0
        ? `${message} Auto-skip paused after repeated errors.`
        : message;

    effects.toasts.push({ level: 'error', message: toastMessage });
    effects.directives.push({
      type: 'screen.overlay',
      payload: {
        visible: true,
        reason: 'error',
        message: toastMessage,
        autoHideMs: 0,
      },
    });

    if (canAutoSkip) {
      effects.scheduleAutoSkipMs = 3000;
    } else if (this.state.queue.length === 0) {
      effects.scheduleAutoRecoverMs = 4000;
    }

    this.bumpVersion();
    effects.broadcastState = true;
    return effects;
  }

  public onLoadTimeout(): TransitionEffects {
    const effects = emptyEffects();
    if (this.state.playback.status !== 'LOADING') return effects;
    return this.onScreenPlayerError({
      videoId: this.state.playback.currentItem?.track.videoId ?? null,
      ytErrorCode: 5,
    });
  }

  public onAutoSkipTimer(): TransitionEffects {
    const effects = emptyEffects();
    if (this.state.playback.status !== 'ERROR') return effects;
    const { item, queue } = takeNextFromQueue(this.state.queue);
    if (!item) {
      this.stopToIdle(effects);
      return effects;
    }
    this.state.queue = queue;
    this.startLoadingItem(item, 0, true, effects);
    return effects;
  }

  public onAutoRecoverTimer(): TransitionEffects {
    const effects = emptyEffects();
    if (this.state.playback.status !== 'ERROR') return effects;
    this.consecutiveErrors = 0;
    this.stopToIdle(effects);
    return effects;
  }

  public onSleepTimerExpired(): TransitionEffects {
    const effects = emptyEffects();
    if (this.state.playback.sleepTimerMode !== 'duration') {
      return effects;
    }
    this.state.playback.sleepTimerMode = 'off';
    this.state.playback.sleepTimerEndsAtMs = null;
    if (this.state.screenConnected && this.state.playback.currentItem) {
      effects.directives.push({
        type: 'screen.set_volume',
        payload: {
          volume: this.state.playback.volume,
          muted: this.state.playback.muted,
        },
      });
    }
    this.stopToIdle(effects);
    effects.toasts.push({
      level: 'info',
      message: 'Sleep timer ended playback.',
    });
    return effects;
  }

  public getPersistenceSnapshot(): PersistedSessionSeed {
    const nowMs = this.nowFn();
    const isPlaying =
      this.state.playback.status === 'PLAYING' ||
      this.state.playback.status === 'BUFFERING' ||
      this.state.playback.status === 'AD_BREAK';

    return {
      currentItem: this.state.playback.currentItem,
      positionSec: isPlaying
        ? this.estimateCurrentPosition(nowMs)
        : this.state.playback.positionSec,
      wasPlaying: isPlaying || this.statusBeforeDisconnect === 'PLAYING',
      volume: this.state.playback.volume,
      muted: this.state.playback.muted,
      playbackRate: this.state.playback.playbackRate,
      captionsEnabled: this.state.playback.captionsEnabled,
      repeatMode: this.state.playback.repeatMode,
      autoplayEnabled: this.state.playback.autoplayEnabled,
      aspectMode: this.state.playback.aspectMode,
      sponsorBlockEnabled: this.state.playback.sponsorBlockEnabled,
      queue: [...this.state.queue],
      savedAtMs: nowMs,
    };
  }

  private startLoadingItem(
    item: QueueItem,
    startSec: number,
    autoplay: boolean,
    effects: TransitionEffects,
  ): void {
    const nowMs = this.nowFn();
    this.pendingAutoplayOnLoad = autoplay;
    if (item.track.source === 'local') {
      this.state.activeApp = 'home';
    } else if (this.state.activeApp !== 'ytmusic') {
      this.state.activeApp = 'youtube';
    }
    this.state.playback.currentItem = item;
    this.state.playback.status = 'LOADING';
    this.state.playback.positionSec = startSec;
    this.state.playback.durationSec = item.track.durationSec;
    this.state.playback.positionUpdatedAtMs = nowMs;
    this.state.playback.lastError = null;
    this.state.tvDisplayMode = 'OVERLAY';

    effects.cancelPendingTimers = true;
    effects.startedTrack = item.track;
    effects.directives.push({
      type: 'screen.load',
      payload: {
        queueItemId: item.queueItemId,
        videoId: item.track.videoId,
        ...(item.track.playlistId ? { playlistId: item.track.playlistId } : {}),
        source: item.track.source ?? 'youtube',
        mediaUrl: item.track.mediaUrl,
        startSec,
        autoplay,
        volume: this.state.playback.volume,
        muted: this.state.playback.muted,
      },
    });
    effects.directives.push({
      type: 'screen.overlay',
      payload: {
        visible: true,
        reason: 'command',
        autoHideMs: OVERLAY_HIDE_MS,
      },
    });
    if (this.state.playback.playbackRate !== 1) {
      effects.directives.push({
        type: 'screen.set_playback_rate',
        payload: { rate: this.state.playback.playbackRate },
      });
    }
    if (this.state.playback.captionsEnabled) {
      effects.directives.push({
        type: 'screen.set_captions',
        payload: { enabled: true },
      });
    }
    if (this.state.playback.aspectMode !== 'contain') {
      effects.directives.push({
        type: 'screen.set_aspect_mode',
        payload: { mode: this.state.playback.aspectMode },
      });
    }
    effects.scheduleLoadTimeoutMs = 12_000;

    this.bumpVersion();
    effects.broadcastState = true;
    effects.persist = true;
  }

  private stopToIdle(effects: TransitionEffects): void {
    const nowMs = this.nowFn();
    this.state.playback.currentItem = null;
    this.state.playback.status = this.state.screenConnected
      ? 'IDLE'
      : 'SCREEN_DISCONNECTED';
    this.state.playback.positionSec = 0;
    this.state.playback.durationSec = null;
    this.state.playback.positionUpdatedAtMs = nowMs;
    this.state.playback.lastError = null;
    this.state.activeApp = 'home';
    this.state.tvDisplayMode = 'IDLE';

    effects.cancelPendingTimers = true;
    if (this.state.screenConnected) {
      effects.directives.push({ type: 'screen.stop', payload: {} });
    }
    this.bumpVersion();
    effects.broadcastState = true;
    effects.persist = true;
  }

  private pushHistory(item: QueueItem | null): void {
    if (!item) return;
    this.history.push(item);
    if (this.history.length > MAX_HISTORY_ITEMS) {
      this.history.shift();
    }
  }

  private estimateCurrentPosition(nowMs: number): number {
    if (this.state.playback.status !== 'PLAYING') {
      return this.state.playback.positionSec;
    }
    const elapsedSec = Math.max(
      0,
      (nowMs - this.state.playback.positionUpdatedAtMs) / 1000,
    );
    const nextPos = this.state.playback.positionSec + elapsedSec;
    if (this.state.playback.durationSec !== null) {
      return Math.min(nextPos, this.state.playback.durationSec);
    }
    return nextPos;
  }

  private bumpVersion(): void {
    this.state.stateVersion += 1;
    this.state.serverTimeMs = this.nowFn();
  }
}
