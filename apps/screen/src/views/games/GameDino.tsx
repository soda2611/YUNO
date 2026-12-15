import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Footprints, RotateCcw, Trophy } from 'lucide-react';
import type { NativeGameProps } from './types';

const W = 720;
const H = 360;
const GROUND_Y = H - 48;

export function GameDino({ lastDpad, lastGameInput, onBack }: NativeGameProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState<number>(() => {
    try {
      return Number(localStorage.getItem('yuno_dino_best') || 0) || 0;
    } catch {
      return 0;
    }
  });
  const [status, setStatus] = useState<'ready' | 'playing' | 'gameover'>('ready');

  const statusRef = useRef(status);
  statusRef.current = status;
  const bestRef = useRef(best);
  bestRef.current = best;

  const stateRef = useRef({
    dinoY: GROUND_Y - 42,
    velY: 0,
    ducking: false,
    speed: 6.2,
    dist: 0,
    spawnIn: 50,
    obstacles: [] as Array<{ x: number; w: number; h: number; y: number }>,
  });

  const lastDpadSeqRef = useRef<number>(lastDpad?.seq ?? 0);
  const lastInputSeqRef = useRef<number>(lastGameInput?.seq ?? 0);

  const resetAndStart = useCallback(() => {
    stateRef.current = {
      dinoY: GROUND_Y - 42,
      velY: 0,
      ducking: false,
      speed: 6.2,
      dist: 0,
      spawnIn: 48,
      obstacles: [],
    };
    setScore(0);
    setStatus('playing');
  }, []);

  const jump = useCallback(() => {
    if (statusRef.current !== 'playing') {
      resetAndStart();
      stateRef.current.velY = -12.6;
      return;
    }
    const st = stateRef.current;
    const h = st.ducking ? 24 : 42;
    if (st.dinoY >= GROUND_Y - h - 1) {
      st.velY = -12.6;
    }
  }, [resetAndStart]);

  useEffect(() => {
    if (!lastDpad || lastDpad.seq === lastDpadSeqRef.current) return;
    lastDpadSeqRef.current = lastDpad.seq;
    if (lastDpad.key === 'back') onBack();
    else if (lastDpad.key === 'up' || lastDpad.key === 'enter') {
      stateRef.current.ducking = false;
      jump();
    } else if (lastDpad.key === 'down') {
      stateRef.current.ducking = true;
      window.setTimeout(() => {
        stateRef.current.ducking = false;
      }, 360);
    }
  }, [jump, lastDpad, onBack]);

  useEffect(() => {
    if (!lastGameInput || lastGameInput.seq === lastInputSeqRef.current) return;
    lastInputSeqRef.current = lastGameInput.seq;
    if (lastGameInput.kind === 'smart_action') {
      jump();
      return;
    }
    if (lastGameInput.kind === 'key') {
      const k = lastGameInput.code || lastGameInput.key;
      if (k === 'ArrowDown' || k === 'KeyS') {
        stateRef.current.ducking = lastGameInput.action !== 'up';
      } else if (lastGameInput.action !== 'up') {
        if (k === 'Space' || k === ' ' || k === 'ArrowUp' || k === 'KeyW' || k === 'Enter') {
          jump();
        } else if (k === 'Escape') {
          onBack();
        }
      }
    }
  }, [jump, lastGameInput, onBack]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'ArrowUp' || e.key.toLowerCase() === 'w' || e.key === 'Enter') {
        e.preventDefault();
        jump();
      } else if (e.key === 'ArrowDown' || e.key.toLowerCase() === 's') {
        e.preventDefault();
        stateRef.current.ducking = true;
      } else if (e.key === 'Escape' || e.key === 'Backspace') {
        e.preventDefault();
        onBack();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown' || e.key.toLowerCase() === 's') {
        stateRef.current.ducking = false;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [jump, onBack]);

  useEffect(() => {
    let raf = 0;
    const dinoX = 88;

    const loop = () => {
      const ctx = canvasRef.current?.getContext('2d');
      const st = stateRef.current;
      const dinoH = st.ducking ? 24 : 42;
      const dinoW = st.ducking ? 42 : 30;

      if (statusRef.current === 'playing') {
        st.velY += st.ducking ? 1.15 : 0.66;
        st.dinoY += st.velY;
        if (st.dinoY >= GROUND_Y - dinoH) {
          st.dinoY = GROUND_Y - dinoH;
          st.velY = 0;
        }

        st.dist += st.speed;
        st.speed = Math.min(12.5, 6.2 + st.dist / 3600);
        const nextScore = Math.floor(st.dist / 12);
        setScore(nextScore);
        if (nextScore > bestRef.current) {
          setBest(nextScore);
          try {
            localStorage.setItem('yuno_dino_best', String(nextScore));
          } catch {
            // ignore
          }
        }

        st.spawnIn -= 1;
        if (st.spawnIn <= 0) {
          const isDrone = nextScore > 120 && Math.random() < 0.3;
          if (isDrone) {
            st.obstacles.push({
              x: W + 20,
              w: 36,
              h: 22,
              y: GROUND_Y - (Math.random() < 0.5 ? 54 : 30),
            });
          } else {
            const h = 28 + Math.floor(Math.random() * 24);
            st.obstacles.push({
              x: W + 20,
              w: 22 + Math.floor(Math.random() * 14),
              h,
              y: GROUND_Y - h,
            });
          }
          st.spawnIn = 46 + Math.floor(Math.random() * 44);
        }

        for (const o of st.obstacles) {
          o.x -= st.speed;
          const overlapX = dinoX + dinoW - 4 > o.x && dinoX + 4 < o.x + o.w;
          const overlapY = st.dinoY + dinoH - 4 > o.y && st.dinoY + 4 < o.y + o.h;
          if (overlapX && overlapY) {
            setStatus('gameover');
          }
        }
        st.obstacles = st.obstacles.filter((o) => o.x + o.w > -20);
      }

      if (ctx) {
        ctx.fillStyle = '#0B0B10';
        ctx.fillRect(0, 0, W, H);

        // Ground line
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, GROUND_Y);
        ctx.lineTo(W, GROUND_Y);
        ctx.stroke();

        // Dino
        ctx.shadowColor = '#FF0033';
        ctx.shadowBlur = 12;
        ctx.fillStyle = '#FF0033';
        ctx.fillRect(dinoX, st.dinoY, dinoW, dinoH);
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(dinoX + dinoW - 9, st.dinoY + 6, 4, 4);

        // Obstacles
        for (const o of st.obstacles) {
          ctx.fillStyle = '#34D399';
          ctx.fillRect(o.x, o.y, o.w, o.h);
        }
      }

      raf = window.requestAnimationFrame(loop);
    };

    raf = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="flex h-full w-full flex-col items-center justify-center bg-[#0A0A0C] px-8 py-6 text-white">
      <div className="mb-4 flex w-full max-w-[720px] items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-2 rounded-full border border-white/10 bg-[#141418] px-4 py-2 text-sm font-medium text-zinc-200 hover:border-[#FF0033]/50 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Arcade</span>
        </button>

        <div className="flex items-center gap-2 text-lg font-semibold">
          <Footprints className="h-5 w-5 text-emerald-400" />
          <span>Cyber Dino</span>
        </div>

        <div className="flex items-center gap-3 font-mono text-sm">
          <span className="text-zinc-400">
            Score <strong className="text-white">{score}</strong>
          </span>
          <span className="flex items-center gap-1 text-amber-400">
            <Trophy className="h-4 w-4" />
            <strong>{best}</strong>
          </span>
        </div>
      </div>

      <div className="relative w-full max-w-[720px] overflow-hidden rounded-3xl border border-white/15 bg-[#0B0B10] shadow-2xl">
        <canvas
          ref={canvasRef}
          width={W}
          height={H}
          onClick={jump}
          className="block aspect-[720/360] w-full cursor-pointer"
        />

        {status === 'ready' && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-black/35">
            <div className="rounded-full border border-white/15 bg-[#141418]/90 px-6 py-2.5 text-sm font-semibold text-white">
              Press Space / Jump / OK to Run
            </div>
          </div>
        )}

        {status === 'gameover' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/75 backdrop-blur-sm">
            <div className="text-3xl font-bold text-white">Crashed</div>
            <div className="mt-2 font-mono text-base text-zinc-300">
              Score: {score} · Best: {best}
            </div>
            <button
              type="button"
              onClick={jump}
              className="mt-5 flex items-center gap-2 rounded-full bg-[#FF0033] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#FF2A4B]"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Run Again</span>
            </button>
          </div>
        )}
      </div>

      <p className="mt-4 text-xs text-zinc-400">
        Space / Jump / Up: Jump · Down: Duck · Back: Exit
      </p>
    </div>
  );
}
