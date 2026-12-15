import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import type { NativeGameProps } from './types';

const W = 760;
const H = 300;
const GROUND_Y = 244;

// Slim, authentic Chromium T-Rex proportions (20x22)
const DINO_IDLE = [
  '          ######### ',
  '         ###########',
  '         ## ########',
  '         ###########',
  '         ###########',
  '         #####      ',
  '         ########   ',
  '        ######      ',
  '#      #######      ',
  '#     #########     ',
  '##   ########## #   ',
  '### ###########     ',
  ' #############      ',
  '  ###########       ',
  '   #########        ',
  '    #######         ',
  '     ##  ##         ',
  '     ##  ##         ',
  '     ### ###        ',
];

const DINO_RUN_1 = [
  '          ######### ',
  '         ###########',
  '         ## ########',
  '         ###########',
  '         ###########',
  '         #####      ',
  '         ########   ',
  '        ######      ',
  '#      #######      ',
  '#     #########     ',
  '##   ########## #   ',
  '### ###########     ',
  ' #############      ',
  '  ###########       ',
  '   #########        ',
  '    #######         ',
  '     ##  ##         ',
  '     ##             ',
  '     ###            ',
];

const DINO_RUN_2 = [
  '          ######### ',
  '         ###########',
  '         ## ########',
  '         ###########',
  '         ###########',
  '         #####      ',
  '         ########   ',
  '        ######      ',
  '#      #######      ',
  '#     #########     ',
  '##   ########## #   ',
  '### ###########     ',
  ' #############      ',
  '  ###########       ',
  '   #########        ',
  '    #######         ',
  '       ## ##        ',
  '          ##        ',
  '          ###       ',
];

const DINO_DUCK_1 = [
  '               ######### ',
  '              ###########',
  '#      ###### ## ########',
  '##   ####################',
  '######################## ',
  ' ##################      ',
  '  ###############        ',
  '    ####   ####          ',
  '    ##      ##           ',
  '    ###                  ',
];

const DINO_DUCK_2 = [
  '               ######### ',
  '              ###########',
  '#      ###### ## ########',
  '##   ####################',
  '######################## ',
  ' ##################      ',
  '  ###############        ',
  '    ####   ####          ',
  '      ##    ##           ',
  '            ###          ',
];

const CACTUS_SMALL = [
  '   ##   ',
  '   ##   ',
  '#  ##   ',
  '#  ##  #',
  '#  ##  #',
  '#  ##  #',
  '#####  #',
  '   #####',
  '   ##   ',
  '   ##   ',
  '   ##   ',
  '   ##   ',
];

const CACTUS_TALL = [
  '    ###    ',
  '    ###    ',
  '    ###    ',
  '#   ###    ',
  '#   ###   #',
  '#   ###   #',
  '#   ###   #',
  '#####     #',
  '    #######',
  '    ###    ',
  '    ###    ',
  '    ###    ',
  '    ###    ',
  '    ###    ',
  '    ###    ',
];

const PTERO_1 = [
  '    ##       ',
  '   ####      ',
  '  ######     ',
  ' ########    ',
  '############ ',
  '  ###########',
  '     ######  ',
];

const PTERO_2 = [
  '  ######     ',
  '############ ',
  '  ###########',
  '     ######  ',
  '    ####     ',
  '   ###       ',
  '   ##        ',
];

function drawSprite(
  ctx: CanvasRenderingContext2D,
  sprite: string[],
  x: number,
  y: number,
  scale: number,
  color: string,
) {
  ctx.fillStyle = color;
  for (let r = 0; r < sprite.length; r += 1) {
    const row = sprite[r];
    for (let c = 0; c < row.length; c += 1) {
      if (row[c] === '#') {
        ctx.fillRect(Math.round(x + c * scale), Math.round(y + r * scale), scale, scale);
      }
    }
  }
}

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
    dinoY: GROUND_Y - 19 * 2.5,
    velY: 0,
    ducking: false,
    speed: 6.4,
    dist: 0,
    frame: 0,
    spawnIn: 48,
    clouds: [
      { x: 180, y: 66 },
      { x: 460, y: 48 },
      { x: 670, y: 84 },
    ],
    bumps: Array.from({ length: 24 }, (_, i) => ({
      x: i * 34 + (i % 3) * 7,
      w: 2 + (i % 4) * 2,
      yOffset: 6 + (i % 3) * 5,
    })),
    obstacles: [] as Array<{
      kind: 'small' | 'tall' | 'ptero';
      x: number;
      y: number;
      w: number;
      h: number;
    }>,
  });

  const lastDpadSeqRef = useRef<number>(lastDpad?.seq ?? 0);
  const lastInputSeqRef = useRef<number>(lastGameInput?.seq ?? 0);

  const resetAndStart = useCallback(() => {
    stateRef.current.dinoY = GROUND_Y - 19 * 2.5;
    stateRef.current.velY = 0;
    stateRef.current.ducking = false;
    stateRef.current.speed = 6.4;
    stateRef.current.dist = 0;
    stateRef.current.frame = 0;
    stateRef.current.spawnIn = 46;
    stateRef.current.obstacles = [];
    setScore(0);
    setStatus('playing');
  }, []);

  const jump = useCallback(() => {
    if (statusRef.current !== 'playing') {
      resetAndStart();
      stateRef.current.velY = -12.8;
      return;
    }
    const st = stateRef.current;
    const h = st.ducking ? 10 * 2.5 : 19 * 2.5;
    if (st.dinoY >= GROUND_Y - h - 1) {
      st.velY = -12.8;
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
      }, 380);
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
    const dinoX = 76;
    const scale = 2.5;

    const loop = () => {
      const ctx = canvasRef.current?.getContext('2d');
      const st = stateRef.current;
      const dinoH = st.ducking ? 10 * scale : 19 * scale;
      const dinoW = st.ducking ? 25 * scale : 20 * scale;

      if (statusRef.current === 'playing') {
        st.frame += 1;
        st.velY += st.ducking ? 1.2 : 0.68;
        st.dinoY += st.velY;
        if (st.dinoY >= GROUND_Y - dinoH) {
          st.dinoY = GROUND_Y - dinoH;
          st.velY = 0;
        }

        st.dist += st.speed;
        st.speed = Math.min(13, 6.4 + st.dist / 3600);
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

        for (const c of st.clouds) {
          c.x -= 1.1;
          if (c.x < -60) c.x = W + 40;
        }
        for (const b of st.bumps) {
          b.x -= st.speed;
          if (b.x < -20) b.x = W + 10;
        }

        st.spawnIn -= 1;
        if (st.spawnIn <= 0) {
          const isPtero = nextScore > 160 && Math.random() < 0.28;
          if (isPtero) {
            const pScale = 3;
            st.obstacles.push({
              kind: 'ptero',
              x: W + 20,
              y: GROUND_Y - (Math.random() < 0.5 ? 74 : 42),
              w: 13 * pScale,
              h: 7 * pScale,
            });
          } else {
            const tall = Math.random() < 0.45;
            const sprite = tall ? CACTUS_TALL : CACTUS_SMALL;
            const w = sprite[0].length * scale;
            const h = sprite.length * scale;
            st.obstacles.push({
              kind: tall ? 'tall' : 'small',
              x: W + 20,
              y: GROUND_Y - h,
              w,
              h,
            });
          }
          st.spawnIn = 46 + Math.floor(Math.random() * 44);
        }

        for (const o of st.obstacles) {
          o.x -= st.speed;
          const overlapX = dinoX + dinoW - 10 > o.x && dinoX + 8 < o.x + o.w;
          const overlapY = st.dinoY + dinoH - 6 > o.y && st.dinoY + 6 < o.y + o.h;
          if (overlapX && overlapY) {
            setStatus('gameover');
          }
        }
        st.obstacles = st.obstacles.filter((o) => o.x + o.w > -40);
      }

      if (ctx) {
        ctx.imageSmoothingEnabled = false;
        const nightPhase = Math.floor(Math.floor(st.dist / 12) / 700) % 2 === 1;
        const bg = nightPhase ? '#0D0D12' : '#141418';
        const fg = nightPhase ? '#F4F4F5' : '#E4E4E7';
        const muted = nightPhase ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.25)';

        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, W, H);

        // Clouds
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        for (const c of st.clouds) {
          ctx.fillRect(Math.round(c.x), c.y, 44, 10);
          ctx.fillRect(Math.round(c.x) + 10, c.y - 6, 22, 6);
        }

        // Ground & pebbles
        ctx.fillStyle = muted;
        ctx.fillRect(0, GROUND_Y, W, 2);
        for (const b of st.bumps) {
          ctx.fillRect(Math.round(b.x), GROUND_Y + b.yOffset, b.w, 2);
        }

        // Obstacles
        for (const o of st.obstacles) {
          if (o.kind === 'ptero') {
            const pSprite = Math.floor(st.frame / 10) % 2 === 0 ? PTERO_1 : PTERO_2;
            drawSprite(ctx, pSprite, o.x, o.y, scale, fg);
          } else {
            const cSprite = o.kind === 'tall' ? CACTUS_TALL : CACTUS_SMALL;
            drawSprite(ctx, cSprite, o.x, o.y, scale, '#34D399');
          }
        }

        // Dino sprite
        const onGround = st.dinoY >= GROUND_Y - dinoH - 1;
        let dinoSprite = DINO_IDLE;
        if (statusRef.current === 'playing' && onGround) {
          const legFrame = Math.floor(st.frame / 6) % 2;
          if (st.ducking) {
            dinoSprite = legFrame === 0 ? DINO_DUCK_1 : DINO_DUCK_2;
          } else {
            dinoSprite = legFrame === 0 ? DINO_RUN_1 : DINO_RUN_2;
          }
        } else if (st.ducking) {
          dinoSprite = DINO_DUCK_1;
        }
        drawSprite(ctx, dinoSprite, dinoX, st.dinoY, scale, fg);

        // Classic HI 00000 00000 HUD
        ctx.font = 'bold 16px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'right';
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        const hiStr = `HI ${String(bestRef.current).padStart(5, '0')}`;
        const curStr = String(Math.floor(st.dist / 12)).padStart(5, '0');
        ctx.fillText(`${hiStr}  ${curStr}`, W - 24, 34);
      }

      raf = window.requestAnimationFrame(loop);
    };

    raf = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="flex h-full w-full flex-col items-center justify-center bg-[#0A0A0C] px-8 py-6 text-white">
      <div className="mb-4 flex w-full max-w-[960px] items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-2 rounded-full border border-white/10 bg-[#141418] px-4 py-2 text-sm font-medium text-zinc-200 hover:border-[#FF0033]/50 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Arcade</span>
        </button>

        <div className="text-base font-semibold tracking-wide text-zinc-100">
          Chrome T-Rex Runner
        </div>

        <div className="font-mono text-xs text-zinc-400">
          Best <strong className="text-white">{best}</strong>
        </div>
      </div>

      <div className="relative w-full max-w-[960px] overflow-hidden rounded-3xl border border-white/15 bg-[#141418] shadow-2xl">
        <canvas
          ref={canvasRef}
          width={W}
          height={H}
          onClick={jump}
          className="block aspect-[760/300] w-full cursor-pointer"
        />

        {status === 'ready' && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <div className="rounded-full border border-white/15 bg-black/70 px-6 py-2.5 text-sm font-semibold text-white backdrop-blur-sm">
              Press Space / Jump / OK to Run
            </div>
          </div>
        )}

        {status === 'gameover' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/55 backdrop-blur-[2px]">
            <div className="font-mono text-2xl font-bold tracking-[0.28em] text-white">
              G A M E   O V E R
            </div>
            <div className="mt-2 font-mono text-sm text-zinc-300">
              Score: {score} · Best: {best}
            </div>
            <button
              type="button"
              onClick={jump}
              className="mt-5 flex items-center gap-2 rounded-full bg-[#FF0033] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#FF2A4B]"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Restart</span>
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
