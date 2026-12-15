import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Feather, RotateCcw, Trophy } from 'lucide-react';
import type { NativeGameProps } from './types';

const W = 720;
const H = 420;

export function GameFlappy({ lastDpad, lastGameInput, onBack }: NativeGameProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState<number>(() => {
    try {
      return Number(localStorage.getItem('yuno_flappy_best') || 0) || 0;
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
    birdY: H / 2,
    vel: 0,
    pipes: [] as Array<{ x: number; gapY: number; passed: boolean }>,
    frame: 0,
    score: 0,
  });

  const lastDpadSeqRef = useRef<number>(lastDpad?.seq ?? 0);
  const lastInputSeqRef = useRef<number>(lastGameInput?.seq ?? 0);

  const reset = useCallback(() => {
    stateRef.current = {
      birdY: H / 2,
      vel: 0,
      pipes: [{ x: W + 60, gapY: H / 2, passed: false }],
      frame: 0,
      score: 0,
    };
    setScore(0);
    setStatus('ready');
  }, []);

  const flap = useCallback(() => {
    if (statusRef.current === 'gameover') {
      reset();
      stateRef.current.vel = -6.6;
      setStatus('playing');
      return;
    }
    if (statusRef.current === 'ready') {
      setStatus('playing');
    }
    stateRef.current.vel = -6.6;
  }, [reset]);

  useEffect(() => {
    if (!lastDpad || lastDpad.seq === lastDpadSeqRef.current) return;
    lastDpadSeqRef.current = lastDpad.seq;
    if (lastDpad.key === 'back') onBack();
    else if (lastDpad.key === 'up' || lastDpad.key === 'enter') flap();
  }, [flap, lastDpad, onBack]);

  useEffect(() => {
    if (!lastGameInput || lastGameInput.seq === lastInputSeqRef.current) return;
    lastInputSeqRef.current = lastGameInput.seq;
    if (lastGameInput.kind === 'smart_action') {
      flap();
      return;
    }
    if (lastGameInput.kind === 'key' && lastGameInput.action !== 'up') {
      const k = lastGameInput.code || lastGameInput.key;
      if (k === 'Space' || k === ' ' || k === 'ArrowUp' || k === 'KeyW' || k === 'Enter') {
        flap();
      } else if (k === 'Escape') {
        onBack();
      }
    }
  }, [flap, lastGameInput, onBack]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'ArrowUp' || e.key.toLowerCase() === 'w' || e.key === 'Enter') {
        e.preventDefault();
        flap();
      } else if (e.key === 'Escape' || e.key === 'Backspace') {
        e.preventDefault();
        onBack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [flap, onBack]);

  useEffect(() => {
    let raf = 0;
    const birdX = 160;
    const birdR = 14;
    const gapH = 132;
    const pipeW = 56;

    const loop = () => {
      const ctx = canvasRef.current?.getContext('2d');
      const st = stateRef.current;

      if (statusRef.current === 'playing') {
        st.frame += 1;
        st.vel += 0.34;
        st.birdY += st.vel;

        if (st.frame % 95 === 0) {
          const minGap = 95;
          const maxGap = H - 95;
          const gapY = minGap + Math.random() * (maxGap - minGap);
          st.pipes.push({ x: W + 20, gapY, passed: false });
        }

        for (const p of st.pipes) {
          p.x -= 3.2;
          if (!p.passed && p.x + pipeW < birdX) {
            p.passed = true;
            st.score += 1;
            setScore(st.score);
            if (st.score > bestRef.current) {
              setBest(st.score);
              try {
                localStorage.setItem('yuno_flappy_best', String(st.score));
              } catch {
                // ignore
              }
            }
          }
          const inX = birdX + birdR > p.x && birdX - birdR < p.x + pipeW;
          const hitTop = st.birdY - birdR < p.gapY - gapH / 2;
          const hitBot = st.birdY + birdR > p.gapY + gapH / 2;
          if (inX && (hitTop || hitBot)) {
            setStatus('gameover');
          }
        }
        st.pipes = st.pipes.filter((p) => p.x + pipeW > -40);

        if (st.birdY + birdR >= H - 16 || st.birdY - birdR <= 0) {
          setStatus('gameover');
        }
      }

      if (ctx) {
        ctx.fillStyle = '#0B0B10';
        ctx.fillRect(0, 0, W, H);

        // Subtle grid
        ctx.strokeStyle = 'rgba(255,255,255,0.04)';
        ctx.lineWidth = 1;
        for (let x = 0; x < W; x += 40) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, H);
          ctx.stroke();
        }

        // Pipes
        for (const p of st.pipes) {
          const topH = p.gapY - gapH / 2;
          const botY = p.gapY + gapH / 2;
          ctx.fillStyle = '#10B981';
          ctx.fillRect(p.x, 0, pipeW, topH);
          ctx.fillRect(p.x, botY, pipeW, H - botY - 16);
          ctx.fillStyle = 'rgba(255,255,255,0.18)';
          ctx.fillRect(p.x + 4, 0, 6, topH);
          ctx.fillRect(p.x + 4, botY, 6, H - botY - 16);
        }

        // Ground
        ctx.fillStyle = '#181822';
        ctx.fillRect(0, H - 16, W, 16);

        // Bird
        ctx.save();
        ctx.translate(birdX, st.birdY);
        ctx.rotate(Math.max(-0.45, Math.min(0.6, st.vel * 0.06)));
        ctx.shadowColor = '#FF0033';
        ctx.shadowBlur = 16;
        ctx.fillStyle = '#FF0033';
        ctx.beginPath();
        ctx.arc(0, 0, birdR, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(5, -4, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      raf = window.requestAnimationFrame(loop);
    };

    raf = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(raf);
  }, []);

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
          <Feather className="h-5 w-5 text-[#FF0033]" />
          <span>Flappy Neon</span>
        </div>

        <div className="flex items-center gap-4 font-mono text-sm">
          <span className="text-zinc-400">
            Score <strong className="text-white">{score}</strong>
          </span>
          <span className="flex items-center gap-1 text-amber-400">
            <Trophy className="h-4 w-4" />
            <strong>{best}</strong>
          </span>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center">
        <div className="relative h-full max-h-full w-auto max-w-full aspect-[720/420] overflow-hidden rounded-3xl border border-white/15 bg-[#0B0B10] shadow-2xl">
          <canvas
            ref={canvasRef}
            width={W}
            height={H}
            onClick={flap}
            className="block h-full w-full cursor-pointer"
          />

        {status === 'ready' && (
          <div className="yuno-backdrop-in pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-black/35">
            <div className="yuno-modal-in rounded-full border border-white/15 bg-[#141418]/90 px-6 py-2.5 text-sm font-semibold text-white">
              Press Space / Jump / OK to Flap
            </div>
          </div>
        )}

        {status === 'gameover' && (
          <div className="yuno-backdrop-in absolute inset-0 flex flex-col items-center justify-center bg-black/75 backdrop-blur-sm">
            <div className="yuno-modal-in flex flex-col items-center">
              <div className="text-3xl font-bold text-white">Game Over</div>
              <div className="mt-2 font-mono text-base text-zinc-300">
                Score: {score} · Best: {best}
              </div>
              <button
                type="button"
                onClick={flap}
                className="mt-5 flex items-center gap-2 rounded-full bg-[#FF0033] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#FF2A4B]"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Play Again</span>
              </button>
            </div>
          </div>
        )}
        </div>
      </div>

      <p className="mt-3 shrink-0 text-center text-xs text-zinc-400">
        Space / Jump / Up: Flap · Back: Exit
      </p>
    </div>
  );
}
