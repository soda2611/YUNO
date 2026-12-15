import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import type { NativeGameProps } from './types';

export function DinoIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 22 22" fill="currentColor" className={className} aria-hidden="true">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M11 1h8v1h1v5h-5v1h3v1h-5v1h2v1h2v2h-1v-1h-1v4h-1v1h-1v3h1v1h-2v-4h-2v4h1v1H7v-4H6v-1H4v-1H3v-1H2v-1H1v-4h1v2h1v1h2v-1h2v-1h2V9h1V2h1V1zm2 2v1h1V3h-1z"
      />
    </svg>
  );
}

export function GameDino({ lastDpad, lastGameInput, onBack }: NativeGameProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const lastDpadSeqRef = useRef<number>(lastDpad?.seq ?? 0);
  const lastInputSeqRef = useRef<number>(lastGameInput?.seq ?? 0);

  const [score, setScore] = useState(0);
  const [highScore, setHighScore] = useState(0);
  const [crashed, setCrashed] = useState(false);

  const sendDinoKey = useCallback(
    (eventType: 'keydown' | 'keyup', keyCode: number) => {
      iframeRef.current?.contentWindow?.postMessage(
        { type: 'yuno-dino-key', eventType, keyCode },
        window.location.origin,
      );
    },
    [],
  );

  const tapKey = useCallback(
    (keyCode: number, holdMs = 90) => {
      sendDinoKey('keydown', keyCode);
      window.setTimeout(() => sendDinoKey('keyup', keyCode), holdMs);
    },
    [sendDinoKey],
  );

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      if (ev.data?.type !== 'yuno-dino-hud') return;
      if (typeof ev.data.score === 'number') setScore(ev.data.score);
      if (typeof ev.data.highScore === 'number') setHighScore(ev.data.highScore);
      if (typeof ev.data.crashed === 'boolean') setCrashed(ev.data.crashed);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    if (!lastDpad || lastDpad.seq === lastDpadSeqRef.current) return;
    lastDpadSeqRef.current = lastDpad.seq;
    if (lastDpad.key === 'back') {
      onBack();
    } else if (lastDpad.key === 'up' || lastDpad.key === 'enter') {
      tapKey(32);
    } else if (lastDpad.key === 'down') {
      tapKey(40, 340);
    }
  }, [lastDpad, onBack, tapKey]);

  useEffect(() => {
    if (!lastGameInput || lastGameInput.seq === lastInputSeqRef.current) return;
    lastInputSeqRef.current = lastGameInput.seq;
    if (lastGameInput.kind === 'smart_action') {
      tapKey(32);
      return;
    }
    if (lastGameInput.kind === 'key') {
      const k = lastGameInput.code || lastGameInput.key;
      const evType = lastGameInput.action === 'up' ? 'keyup' : 'keydown';
      if (k === 'ArrowDown' || k === 'KeyS') {
        if (lastGameInput.action === 'tap') tapKey(40, 260);
        else sendDinoKey(evType, 40);
      } else if (k === 'Space' || k === ' ' || k === 'ArrowUp' || k === 'KeyW' || k === 'Enter') {
        if (lastGameInput.action === 'tap') tapKey(32);
        else sendDinoKey(evType, 32);
      } else if (k === 'Escape' && lastGameInput.action !== 'up') {
        onBack();
      }
    }
  }, [lastGameInput, onBack, sendDinoKey, tapKey]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'ArrowUp' || e.key.toLowerCase() === 'w' || e.key === 'Enter') {
        e.preventDefault();
        sendDinoKey('keydown', 32);
      } else if (e.key === 'ArrowDown' || e.key.toLowerCase() === 's') {
        e.preventDefault();
        sendDinoKey('keydown', 40);
      } else if (e.key === 'Escape' || e.key === 'Backspace') {
        e.preventDefault();
        onBack();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'ArrowUp' || e.key.toLowerCase() === 'w' || e.key === 'Enter') {
        sendDinoKey('keyup', 32);
      } else if (e.key === 'ArrowDown' || e.key.toLowerCase() === 's') {
        sendDinoKey('keyup', 40);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [onBack, sendDinoKey]);

  return (
    <div className="flex h-full w-full flex-col bg-[#0A0A0C] px-8 py-6 text-white lg:px-14 lg:py-8">
      <div className="mb-4 flex w-full shrink-0 items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-2 rounded-full border border-white/10 bg-[#141418] px-4 py-2 text-sm font-medium text-zinc-200 hover:border-[#FF0033]/50 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Arcade</span>
        </button>

        <div className="flex items-center gap-2 text-xl font-semibold">
          <DinoIcon className="h-6 w-6 text-emerald-400" />
          <span>Chrome T-Rex Runner</span>
        </div>

        <div className="font-mono text-base font-bold tracking-widest text-zinc-200 tabular-nums">
          <span className="text-zinc-500">HI {String(highScore).padStart(5, '0')}</span>{' '}
          <span className="ml-2 text-white">{String(score).padStart(5, '0')}</span>
        </div>
      </div>

      <div className="relative min-h-0 flex-1 w-full overflow-hidden rounded-3xl border border-white/15 bg-[#141418] shadow-2xl">
        <iframe
          ref={iframeRef}
          src="/screen/dino/index.html"
          title="Chrome T-Rex Runner"
          className="block h-full w-full border-0 bg-[#141418]"
        />

        {crashed && (
          <div className="yuno-backdrop-in absolute inset-0 flex flex-col items-center justify-center bg-black/35 backdrop-blur-[1px]">
            <div className="yuno-modal-in flex flex-col items-center">
              <div className="font-mono text-4xl font-bold tracking-[0.38em] text-white drop-shadow-lg">
                GAME OVER
              </div>
              <button
                type="button"
                onClick={() => tapKey(32)}
                className="mt-6 flex items-center gap-2 rounded-full bg-[#FF0033] px-6 py-3 text-sm font-semibold text-white shadow-xl transition hover:bg-[#FF2A4B]"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Play Again</span>
              </button>
            </div>
          </div>
        )}
      </div>

      <p className="mt-3 shrink-0 text-center text-xs text-zinc-400">
        Space / Jump / Up: Jump · Down: Duck · Back: Exit
      </p>
    </div>
  );
}
