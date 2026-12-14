import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Gamepad2, RotateCcw, Trophy } from 'lucide-react';

interface ArcadeViewProps {
  lastDpad?: { key: 'up' | 'down' | 'left' | 'right' | 'enter' | 'back'; seq: number } | null;
  onExit: () => void;
}

const GRID_SIZE = 20;
type Point = { x: number; y: number };

function randomFood(snake: Point[]): Point {
  const occupied = new Set(snake.map((p) => `${p.x},${p.y}`));
  for (let i = 0; i < 100; i += 1) {
    const x = Math.floor(Math.random() * GRID_SIZE);
    const y = Math.floor(Math.random() * GRID_SIZE);
    if (!occupied.has(`${x},${y}`)) return { x, y };
  }
  return { x: 0, y: 0 };
}

export function ArcadeView({ lastDpad, onExit }: ArcadeViewProps) {
  const [snake, setSnake] = useState<Point[]>([
    { x: 10, y: 10 },
    { x: 9, y: 10 },
    { x: 8, y: 10 },
  ]);
  const [food, setFood] = useState<Point>({ x: 15, y: 10 });
  const [score, setScore] = useState(0);
  const [highScore, setHighScore] = useState<number>(() => {
    try {
      return Number(localStorage.getItem('yuno_arcade_high') || 0) || 0;
    } catch {
      return 0;
    }
  });
  const [gameOver, setGameOver] = useState(false);

  const dirRef = useRef<Point>({ x: 1, y: 0 });
  const nextDirRef = useRef<Point>({ x: 1, y: 0 });
  const lastHandledSeqRef = useRef<number>(0);

  const resetGame = useCallback(() => {
    const init = [
      { x: 10, y: 10 },
      { x: 9, y: 10 },
      { x: 8, y: 10 },
    ];
    dirRef.current = { x: 1, y: 0 };
    nextDirRef.current = { x: 1, y: 0 };
    setSnake(init);
    setFood(randomFood(init));
    setScore(0);
    setGameOver(false);
  }, []);

  const applyDirection = useCallback(
    (key: 'up' | 'down' | 'left' | 'right' | 'enter' | 'back') => {
      if (key === 'back') {
        onExit();
        return;
      }
      if (key === 'enter' && gameOver) {
        resetGame();
        return;
      }
      const cur = dirRef.current;
      if (key === 'up' && cur.y !== 1) nextDirRef.current = { x: 0, y: -1 };
      else if (key === 'down' && cur.y !== -1) nextDirRef.current = { x: 0, y: 1 };
      else if (key === 'left' && cur.x !== 1) nextDirRef.current = { x: -1, y: 0 };
      else if (key === 'right' && cur.x !== -1) nextDirRef.current = { x: 1, y: 0 };
    },
    [gameOver, onExit, resetGame],
  );

  const applyDirectionRef = useRef(applyDirection);
  applyDirectionRef.current = applyDirection;

  useEffect(() => {
    if (!lastDpad || lastDpad.seq === lastHandledSeqRef.current) return;
    lastHandledSeqRef.current = lastDpad.seq;
    applyDirectionRef.current(lastDpad.key);
  }, [lastDpad]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowUp' || e.key.toLowerCase() === 'w') {
        e.preventDefault();
        applyDirection('up');
      } else if (e.key === 'ArrowDown' || e.key.toLowerCase() === 's') {
        e.preventDefault();
        applyDirection('down');
      } else if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'a') {
        e.preventDefault();
        applyDirection('left');
      } else if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'd') {
        e.preventDefault();
        applyDirection('right');
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        applyDirection('enter');
      } else if (e.key === 'Escape' || e.key === 'Backspace') {
        e.preventDefault();
        applyDirection('back');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [applyDirection]);

  useEffect(() => {
    if (gameOver) return;
    const timer = window.setInterval(() => {
      setSnake((prev) => {
        const dir = nextDirRef.current;
        dirRef.current = dir;
        const head = {
          x: (prev[0].x + dir.x + GRID_SIZE) % GRID_SIZE,
          y: (prev[0].y + dir.y + GRID_SIZE) % GRID_SIZE,
        };

        if (prev.some((p) => p.x === head.x && p.y === head.y)) {
          setGameOver(true);
          return prev;
        }

        const ate = head.x === food.x && head.y === food.y;
        const nextSnake = ate ? [head, ...prev] : [head, ...prev.slice(0, -1)];
        if (ate) {
          setFood(randomFood(nextSnake));
          setScore((s) => {
            const nextScore = s + 10;
            if (nextScore > highScore) {
              setHighScore(nextScore);
              try {
                localStorage.setItem('yuno_arcade_high', String(nextScore));
              } catch {
                // ignore
              }
            }
            return nextScore;
          });
        }
        return nextSnake;
      });
    }, 150);
    return () => window.clearInterval(timer);
  }, [food, gameOver, highScore]);

  return (
    <div className="flex h-full w-full flex-col items-center justify-center bg-[#0A0A0C] px-8 py-6 text-white">
      <div className="mb-5 flex w-full max-w-xl items-center justify-between">
        <button
          type="button"
          onClick={onExit}
          className="flex items-center gap-2 rounded-full border border-white/10 bg-[#141418] px-4 py-2 text-sm font-medium text-zinc-200 hover:border-[#FF0033]/50 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Home OS</span>
        </button>

        <div className="flex items-center gap-2 text-lg font-semibold">
          <Gamepad2 className="h-5 w-5 text-[#FF0033]" />
          <span>YUNO Arcade</span>
        </div>

        <div className="flex items-center gap-4 font-mono text-sm">
          <span className="text-zinc-400">
            Score <strong className="text-white">{score}</strong>
          </span>
          <span className="flex items-center gap-1 text-amber-400">
            <Trophy className="h-4 w-4" />
            <strong>{highScore}</strong>
          </span>
        </div>
      </div>

      <div
        className="relative grid aspect-square w-full max-w-[460px] overflow-hidden rounded-3xl border border-white/15 bg-[#111116] p-2 shadow-2xl"
        style={{
          gridTemplateColumns: `repeat(${GRID_SIZE}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${GRID_SIZE}, minmax(0, 1fr))`,
        }}
      >
        {snake.map((seg, i) => (
          <div
            key={`${seg.x}-${seg.y}-${i}`}
            style={{
              gridColumnStart: seg.x + 1,
              gridRowStart: seg.y + 1,
            }}
            className={`m-[1px] rounded-sm ${
              i === 0 ? 'bg-[#FF0033] shadow-[0_0_8px_#FF0033]' : 'bg-white/85'
            }`}
          />
        ))}
        <div
          style={{
            gridColumnStart: food.x + 1,
            gridRowStart: food.y + 1,
          }}
          className="m-[2px] animate-pulse rounded-full bg-emerald-400 shadow-[0_0_10px_#34d399]"
        />

        {gameOver && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/80 backdrop-blur-sm">
            <div className="text-3xl font-bold text-white">Game Over</div>
            <div className="mt-2 font-mono text-base text-zinc-300">
              Final Score: {score}
            </div>
            <button
              type="button"
              onClick={resetGame}
              className="mt-5 flex items-center gap-2 rounded-full bg-[#FF0033] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#FF2A4B]"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Play Again</span>
            </button>
          </div>
        )}
      </div>

      <p className="mt-4 text-xs text-zinc-400">
        Control with TV Remote D-Pad on your phone or arrow keys
      </p>
    </div>
  );
}
