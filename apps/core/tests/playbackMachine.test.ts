import { describe, expect, it } from 'vitest';
import type { MobileCommand, VideoTrack } from '@yuno/protocol';
import { PlaybackEngine } from '../src/state/playbackMachine.js';

function makeTrack(id: string, durationSec = 180): VideoTrack {
  return {
    videoId: id.padEnd(11, 'x').slice(0, 11),
    title: `Video ${id}`,
    channelTitle: 'Test Channel',
    thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    durationSec,
    embeddable: true,
  };
}

function makeCmd<T extends MobileCommand['type']>(
  type: T,
  payload: Extract<MobileCommand, { type: T }>['payload'],
  commandId = 'cmd-1',
): MobileCommand {
  return {
    v: 1,
    type,
    messageId: 'msg-1',
    commandId,
    timestampMs: 1_000_000,
    payload,
  } as MobileCommand;
}

function createEngine() {
  let now = 1_000_000;
  const engine = new PlaybackEngine({
    deviceName: 'Test TV',
    pairing: {
      code: 'ABC123',
      expiresAtMs: now + 60_000,
      lanUrl: 'http://192.168.1.50:7420',
      mdnsUrl: null,
    },
    now: () => now,
  });
  return {
    engine,
    advanceTime: (ms: number) => {
      now += ms;
    },
  };
}

describe('PlaybackEngine state machine', () => {
  it('transitions from SCREEN_DISCONNECTED to IDLE on screen connect', () => {
    const { engine } = createEngine();
    expect(engine.getState().playback.status).toBe('SCREEN_DISCONNECTED');

    const effects = engine.onScreenConnected();
    expect(engine.getState().screenConnected).toBe(true);
    expect(engine.getState().playback.status).toBe('IDLE');
    expect(effects.directives.some((d) => d.type === 'screen.stop')).toBe(true);
  });

  it('plays immediately, clamps seek, and auto-advances queue on end', () => {
    const { engine } = createEngine();
    engine.onScreenConnected();

    const t1 = makeTrack('track000001', 120);
    const t2 = makeTrack('track000002', 200);

    const playRes = engine.handleMobileCommand(
      makeCmd('cmd.play_now', { track: t1 }, 'c1'),
      'phone-1',
    );
    expect(playRes.ok).toBe(true);
    expect(engine.getState().playback.status).toBe('LOADING');
    expect(playRes.effects.directives[0]?.type).toBe('screen.load');

    engine.onScreenPlayerState({
      ytState: 1,
      videoId: t1.videoId,
      positionSec: 0,
      durationSec: 120,
    });
    expect(engine.getState().playback.status).toBe('PLAYING');

    engine.handleMobileCommand(
      makeCmd('cmd.queue_add', { track: t2, position: 'end' }, 'c2'),
      'phone-1',
    );
    expect(engine.getState().queue).toHaveLength(1);

    // Seek beyond duration should clamp to 120
    const seekRes = engine.handleMobileCommand(
      makeCmd('cmd.seek', { positionSec: 999 }, 'c3'),
      'phone-1',
    );
    expect(seekRes.ok).toBe(true);
    expect(engine.getState().playback.positionSec).toBe(120);

    // Current video ends -> auto-loads track 2
    const endEffects = engine.onScreenPlayerState({
      ytState: 0,
      videoId: t1.videoId,
      positionSec: 120,
      durationSec: 120,
    });
    expect(engine.getState().playback.status).toBe('LOADING');
    expect(engine.getState().playback.currentItem?.track.videoId).toBe(t2.videoId);
    expect(engine.getState().queue).toHaveLength(0);
    expect(endEffects.directives.some((d) => d.type === 'screen.load')).toBe(true);
  });

  it('handles cmd.previous restart vs history jump', () => {
    const { engine, advanceTime } = createEngine();
    engine.onScreenConnected();

    const t1 = makeTrack('track000001', 120);
    const t2 = makeTrack('track000002', 120);

    engine.handleMobileCommand(makeCmd('cmd.play_now', { track: t1 }, 'c1'), 'p1');
    engine.onScreenPlayerState({
      ytState: 1,
      videoId: t1.videoId,
      positionSec: 0,
      durationSec: 120,
    });

    engine.handleMobileCommand(makeCmd('cmd.play_now', { track: t2 }, 'c2'), 'p1');
    engine.onScreenPlayerState({
      ytState: 1,
      videoId: t2.videoId,
      positionSec: 0,
      durationSec: 120,
    });

    // At 10s elapsed, previous restarts t2 at 0s
    advanceTime(10_000);
    const restartRes = engine.handleMobileCommand(
      makeCmd('cmd.previous', {}, 'c3'),
      'p1',
    );
    expect(restartRes.ok).toBe(true);
    expect(engine.getState().playback.currentItem?.track.videoId).toBe(t2.videoId);
    expect(engine.getState().playback.positionSec).toBe(0);

    // Within 3s, previous jumps back to t1 and puts t2 at front of queue
    advanceTime(1000);
    const prevRes = engine.handleMobileCommand(
      makeCmd('cmd.previous', {}, 'c4'),
      'p1',
    );
    expect(prevRes.ok).toBe(true);
    expect(engine.getState().playback.currentItem?.track.videoId).toBe(t1.videoId);
    expect(engine.getState().queue[0]?.track.videoId).toBe(t2.videoId);
  });

  it('detects AD_BREAK, blocks seeking during ad, and restores PLAYING after ad', () => {
    const { engine } = createEngine();
    engine.onScreenConnected();

    const t1 = makeTrack('mainvideo01', 180);
    engine.handleMobileCommand(makeCmd('cmd.play_now', { track: t1 }, 'c1'), 'p1');
    engine.onScreenPlayerState({
      ytState: 1,
      videoId: t1.videoId,
      positionSec: 10,
      durationSec: 180,
    });

    // Ad videoId appears
    engine.onScreenPlayerState({
      ytState: 1,
      videoId: 'ad_promo_99',
      positionSec: 1,
      durationSec: 15,
    });
    expect(engine.getState().playback.status).toBe('AD_BREAK');

    // Seeking during ad returns explicit error
    const seekDuringAd = engine.handleMobileCommand(
      makeCmd('cmd.seek', { positionSec: 50 }, 'c2'),
      'p1',
    );
    expect(seekDuringAd.ok).toBe(false);
    expect(seekDuringAd.error?.code).toBe('AD_IN_PROGRESS');

    // Ad finishes (ENDED) -> stays in AD_BREAK until main video resumes
    engine.onScreenPlayerState({
      ytState: 0,
      videoId: 'ad_promo_99',
      positionSec: 15,
      durationSec: 15,
    });
    expect(engine.getState().playback.status).toBe('AD_BREAK');

    // Main video resumes
    engine.onScreenPlayerState({
      ytState: 1,
      videoId: t1.videoId,
      positionSec: 11,
      durationSec: 180,
    });
    expect(engine.getState().playback.status).toBe('PLAYING');
  });

  it('auto-skips embed errors up to 3 consecutive times before pausing loop', () => {
    const { engine } = createEngine();
    engine.onScreenConnected();

    const t1 = makeTrack('badvideo001');
    const t2 = makeTrack('badvideo002');
    const t3 = makeTrack('badvideo003');
    const t4 = makeTrack('goodvideo04');

    engine.handleMobileCommand(makeCmd('cmd.play_now', { track: t1 }, 'c1'), 'p1');
    engine.handleMobileCommand(makeCmd('cmd.queue_add', { track: t2, position: 'end' }, 'c2'), 'p1');
    engine.handleMobileCommand(makeCmd('cmd.queue_add', { track: t3, position: 'end' }, 'c3'), 'p1');
    engine.handleMobileCommand(makeCmd('cmd.queue_add', { track: t4, position: 'end' }, 'c4'), 'p1');

    const e1 = engine.onScreenPlayerError({ videoId: t1.videoId, ytErrorCode: 150 });
    expect(e1.scheduleAutoSkipMs).toBe(3000);
    engine.onAutoSkipTimer();

    const e2 = engine.onScreenPlayerError({ videoId: t2.videoId, ytErrorCode: 101 });
    expect(e2.scheduleAutoSkipMs).toBe(3000);
    engine.onAutoSkipTimer();

    const e3 = engine.onScreenPlayerError({ videoId: t3.videoId, ytErrorCode: 150 });
    expect(e3.scheduleAutoSkipMs).toBeUndefined();
    expect(engine.getState().playback.status).toBe('ERROR');
  });

  it('recovers active playback position when Screen disconnects and reconnects', () => {
    const { engine, advanceTime } = createEngine();
    engine.onScreenConnected();

    const t1 = makeTrack('recover0001', 300);
    engine.handleMobileCommand(makeCmd('cmd.play_now', { track: t1 }, 'c1'), 'p1');
    engine.onScreenPlayerState({
      ytState: 1,
      videoId: t1.videoId,
      positionSec: 42,
      durationSec: 300,
    });

    advanceTime(2000);
    engine.onScreenDisconnected();
    expect(engine.getState().playback.status).toBe('SCREEN_DISCONNECTED');

    const reconnectEffects = engine.onScreenConnected();
    const loadDirective = reconnectEffects.directives.find(
      (d) => d.type === 'screen.load',
    );
    expect(loadDirective).toBeDefined();
    if (loadDirective?.type === 'screen.load') {
      expect(loadDirective.payload.videoId).toBe(t1.videoId);
      expect(loadDirective.payload.startSec).toBe(42);
      expect(loadDirective.payload.autoplay).toBe(true);
    }
  });

  it('supports speed, captions, aspect mode, and repeat-one loop', () => {
    const { engine } = createEngine();
    engine.onScreenConnected();

    const t1 = makeTrack('looptrack01', 120);
    engine.handleMobileCommand(makeCmd('cmd.play_now', { track: t1 }, 'c1'), 'p1');
    engine.onScreenPlayerState({
      ytState: 1,
      videoId: t1.videoId,
      positionSec: 5,
      durationSec: 120,
    });

    const speedRes = engine.handleMobileCommand(
      makeCmd('cmd.set_playback_rate', { rate: 1.5 }, 'c2'),
      'p1',
    );
    expect(speedRes.ok).toBe(true);
    expect(engine.getState().playback.playbackRate).toBe(1.5);
    expect(
      speedRes.effects.directives.some(
        (d) => d.type === 'screen.set_playback_rate' && d.payload.rate === 1.5,
      ),
    ).toBe(true);

    const ccRes = engine.handleMobileCommand(
      makeCmd('cmd.set_captions', { enabled: true }, 'c3'),
      'p1',
    );
    expect(ccRes.ok).toBe(true);
    expect(engine.getState().playback.captionsEnabled).toBe(true);

    const aspectRes = engine.handleMobileCommand(
      makeCmd('cmd.set_aspect_mode', { mode: 'cover' }, 'c4'),
      'p1',
    );
    expect(aspectRes.ok).toBe(true);
    expect(engine.getState().playback.aspectMode).toBe('cover');

    const repeatRes = engine.handleMobileCommand(
      makeCmd('cmd.set_repeat', { mode: 'one' }, 'c5'),
      'p1',
    );
    expect(repeatRes.ok).toBe(true);
    expect(engine.getState().playback.repeatMode).toBe('one');

    // When ENDED arrives with repeatMode === 'one', loop current track from 0s
    const endEffects = engine.onScreenPlayerState({
      ytState: 0,
      videoId: t1.videoId,
      positionSec: 120,
      durationSec: 120,
    });
    expect(engine.getState().playback.status).toBe('PLAYING');
    expect(engine.getState().playback.positionSec).toBe(0);
    expect(
      endEffects.directives.some(
        (d) => d.type === 'screen.seek' && d.payload.positionSec === 0,
      ),
    ).toBe(true);
    expect(endEffects.directives.some((d) => d.type === 'screen.play')).toBe(
      true,
    );
  });

  it('supports sleep timer (duration & end_of_video) and SponsorBlock toggle', () => {
    const { engine } = createEngine();
    engine.onScreenConnected();

    const t1 = makeTrack('sleepvid001', 120);
    engine.handleMobileCommand(makeCmd('cmd.play_now', { track: t1 }, 'c1'), 'p1');
    engine.onScreenPlayerState({
      ytState: 1,
      videoId: t1.videoId,
      positionSec: 10,
      durationSec: 120,
    });

    const timerRes = engine.handleMobileCommand(
      makeCmd('cmd.set_sleep_timer', { mode: 'duration', minutes: 15 }, 'c2'),
      'p1',
    );
    expect(timerRes.ok).toBe(true);
    expect(timerRes.effects.scheduleSleepTimerMs).toBe(15 * 60_000);
    expect(engine.getState().playback.sleepTimerMode).toBe('duration');
    expect(engine.getState().playback.sleepTimerEndsAtMs).not.toBeNull();

    const expiredEffects = engine.onSleepTimerExpired();
    expect(engine.getState().playback.status).toBe('IDLE');
    expect(engine.getState().playback.sleepTimerMode).toBe('off');
    expect(expiredEffects.directives.some((d) => d.type === 'screen.stop')).toBe(true);

    // End of video mode stops even when queue has items
    const t2 = makeTrack('sleepvid002', 120);
    engine.handleMobileCommand(makeCmd('cmd.play_now', { track: t1 }, 'c3'), 'p1');
    engine.handleMobileCommand(
      makeCmd('cmd.queue_add', { track: t2, position: 'end' }, 'c4'),
      'p1',
    );
    engine.handleMobileCommand(
      makeCmd('cmd.set_sleep_timer', { mode: 'end_of_video' }, 'c5'),
      'p1',
    );
    engine.onScreenPlayerState({
      ytState: 0,
      videoId: t1.videoId,
      positionSec: 120,
      durationSec: 120,
    });
    expect(engine.getState().playback.status).toBe('IDLE');
    expect(engine.getState().playback.sleepTimerMode).toBe('off');

    const sbRes = engine.handleMobileCommand(
      makeCmd('cmd.set_sponsor_block', { enabled: false }, 'c6'),
      'p1',
    );
    expect(sbRes.ok).toBe(true);
    expect(engine.getState().playback.sponsorBlockEnabled).toBe(false);
    expect(
      sbRes.effects.directives.some(
        (d) => d.type === 'screen.set_sponsor_block' && d.payload.enabled === false,
      ),
    ).toBe(true);
  });
});
