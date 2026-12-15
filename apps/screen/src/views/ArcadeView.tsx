import { useCallback, useEffect, useRef, useState } from 'react';
import { WEB_GAMES, type GamepadProfile } from '@yuno/protocol';
import {
  ArrowLeft,
  Blocks,
  Feather,
  Footprints,
  Gamepad2,
  Globe,
  Grid2x2,
  RotateCcw,
  Trophy,
} from 'lucide-react';
import { Game2048 } from './games/Game2048';
import { GameDino } from './games/GameDino';
import { GameFlappy } from './games/GameFlappy';
import { GameTetris } from './games/GameTetris';
import type { GameInputPacket } from './games/types';

interface ArcadeViewProps {
  lastDpad?: { key: 'up' | 'down' | 'left' | 'right' | 'enter' | 'back'; seq: number } | null;
  lastGameInput?: GameInputPacket | null;
  initialGame?: string | null;
  onExit: () => void;
  onSelectProfile?: (profile: GamepadProfile) => void;
  onLaunchWebGame?: (url: string, profile: GamepadProfile) => void;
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

function renderGameIcon(gameId: string, url: string, isNative: boolean, iconUrl?: string) {
  if (gameId === '2048') return <Grid2x2 className="h-6 w-6 text-amber-400" />;
  if (gameId === 'tetris') return <Blocks className="h-6 w-6 text-sky-400" />;
  if (gameId === 'flappy') return <Feather className="h-6 w-6 text-violet-400" />;
  if (gameId === 'dino') return <Footprints className="h-6 w-6 text-emerald-400" />;
  if (!isNative) {
    try {
      const host = new URL(url).hostname;
      return (
        <img
          src={iconUrl || `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=128`}
          alt={gameId}
          className="h-7 w-7 rounded-lg object-contain"
        />
      );
    } catch {
      // fall through
    }
  }
  return <Globe className="h-6 w-6 text-zinc-200" />;
}

type ArcadeMode = 'hub' | 'snake' | '2048' | 'tetris' | 'flappy' | 'dino';

function resolveInitialMode(initialGame?: string | null): ArcadeMode {
  if (
    initialGame === 'snake' ||
    initialGame === '2048' ||
    initialGame === 'tetris' ||
    initialGame === 'flappy' ||
    initialGame === 'dino'
  ) {
    return initialGame;
  }
  return 'hub';
}

export function ArcadeView({
  lastDpad,
  lastGameInput,
  initialGame,
  onExit,
  onSelectProfile,
  onLaunchWebGame,
}: ArcadeViewProps) {
  const [mode, setMode] = useState<ArcadeMode>(() => resolveInitialMode(initialGame));
  const [hubFocus, setHubFocus] = useState(0);

  useEffect(() => {
    setMode(resolveInitialMode(initialGame));
  }, [initialGame]);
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
  const lastHandledSeqRef = useRef<number>(lastDpad?.seq ?? 0);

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

  const totalHubItems = 1 + WEB_GAMES.length;

  const activateHubItem = useCallback(
    (idx: number) => {
      if (idx === 0) {
        resetGame();
        onSelectProfile?.('dpad');
        setMode('snake');
        return;
      }
      const game = WEB_GAMES[idx - 1];
      if (!game) return;
      if (game.nativeGameId) {
        onSelectProfile?.(game.profile);
        setMode(game.nativeGameId);
        return;
      }
      onLaunchWebGame?.(game.url, game.profile);
    },
    [onLaunchWebGame, onSelectProfile, resetGame],
  );

  const returnToHub = useCallback(() => {
    onSelectProfile?.('dpad');
    setMode('hub');
  }, [onSelectProfile]);

  const applyDirection = useCallback(
    (key: 'up' | 'down' | 'left' | 'right' | 'enter' | 'back') => {
      if (mode === '2048') {
    return (
      <Game2048
        lastDpad={lastDpad}
        lastGameInput={lastGameInput}
        onBack={returnToHub}
      />
    );
  }
  if (mode === 'tetris') {
    return (
      <GameTetris
        lastDpad={lastDpad}
        lastGameInput={lastGameInput}
        onBack={returnToHub}
      />
    );
  }
  if (mode === 'flappy') {
    return (
      <GameFlappy
        lastDpad={lastDpad}
        lastGameInput={lastGameInput}
        onBack={returnToHub}
      />
    );
  }
  if (mode === 'dino') {
    return (
      <GameDino
        lastDpad={lastDpad}
        lastGameInput={lastGameInput}
        onBack={returnToHub}
      />
    );
  }

  if (mode === 'hub') {
        if (key === 'back') {
          onExit();
          return;
        }
        if (key === 'enter') {
          activateHubItem(hubFocus);
          return;
        }
        const cols = typeof window !== 'undefined' && window.innerWidth >= 1024 ? 3 : 2;
        setHubFocus((prev) => {
          if (key === 'right') return (prev + 1) % totalHubItems;
          if (key === 'left') return (prev - 1 + totalHubItems) % totalHubItems;
          if (key === 'down') return Math.min(totalHubItems - 1, prev + cols);
          if (key === 'up') return Math.max(0, prev - cols);
          return prev;
        });
        return;
      }

      if (key === 'back') {
        setMode('hub');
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
    [activateHubItem, gameOver, hubFocus, mode, onExit, resetGame, totalHubItems],
  );

  const applyDirectionRef = useRef(applyDirection);
  applyDirectionRef.current = applyDirection;

  useEffect(() => {
    if (mode !== 'hub' && mode !== 'snake') return;
    if (!lastDpad || lastDpad.seq === lastHandledSeqRef.current) return;
    lastHandledSeqRef.current = lastDpad.seq;
    applyDirectionRef.current(lastDpad.key);
  }, [lastDpad, mode]);

  useEffect(() => {
    if (mode !== 'hub' && mode !== 'snake') return;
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
  }, [applyDirection, mode]);

  useEffect(() => {
    if (mode !== 'snake' || gameOver) return;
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
  }, [food, gameOver, highScore, mode]);

  if (mode === '2048') {
    return (
      <div key="2048" className="yuno-view-enter h-full w-full">
        <Game2048
          lastDpad={lastDpad}
          lastGameInput={lastGameInput}
          onBack={returnToHub}
        />
      </div>
    );
  }
  if (mode === 'tetris') {
    return (
      <div key="tetris" className="yuno-view-enter h-full w-full">
        <GameTetris
          lastDpad={lastDpad}
          lastGameInput={lastGameInput}
          onBack={returnToHub}
        />
      </div>
    );
  }
  if (mode === 'flappy') {
    return (
      <div key="flappy" className="yuno-view-enter h-full w-full">
        <GameFlappy
          lastDpad={lastDpad}
          lastGameInput={lastGameInput}
          onBack={returnToHub}
        />
      </div>
    );
  }
  if (mode === 'dino') {
    return (
      <div key="dino" className="yuno-view-enter h-full w-full">
        <GameDino
          lastDpad={lastDpad}
          lastGameInput={lastGameInput}
          onBack={returnToHub}
        />
      </div>
    );
  }

  if (mode === 'hub') {
    return (
      <div key="hub" className="yuno-view-enter flex h-full w-full flex-col justify-between bg-[#0A0A0C] px-10 py-8 text-white lg:px-16 lg:py-10">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onExit}
            className="flex items-center gap-2 rounded-full border border-white/10 bg-[#141418] px-4 py-2 text-sm font-medium text-zinc-200 transition hover:border-[#FF0033]/50 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Home OS</span>
          </button>

          <div className="flex items-center gap-2.5 text-xl font-semibold">
            <Gamepad2 className="h-6 w-6 text-emerald-400" />
            <span>Arcade & Web Games</span>
          </div>

          <div className="flex items-center gap-1.5 rounded-full border border-white/10 bg-[#141418] px-3.5 py-1.5 font-mono text-xs text-amber-400">
            <Trophy className="h-3.5 w-3.5" />
            <span>Snake Best: {highScore}</span>
          </div>
        </div>

        <div className="mx-auto grid w-full max-w-5xl grid-cols-2 gap-4 lg:grid-cols-3">
          <button
            type="button"
            onClick={() => activateHubItem(0)}
            className={`flex flex-col items-start justify-between rounded-3xl border bg-gradient-to-br from-[#FF0033]/25 to-[#FF0033]/5 p-5 text-left transition-all duration-200 ${
              hubFocus === 0
                ? 'scale-[1.03] border-white ring-2 ring-white shadow-2xl'
                : 'border-[#FF0033]/35 opacity-85 hover:opacity-100'
            }`}
          >
            <div className="flex w-full items-center justify-between">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-black/45">
                <Gamepad2 className="h-6 w-6 text-[#FF0033]" />
              </div>
              <span className="rounded-full bg-black/45 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-200">
                D-Pad
              </span>
            </div>
            <div className="mt-5">
              <div className="text-lg font-semibold text-white">Neon Snake</div>
              <div className="mt-0.5 text-xs text-zinc-300">
                Classic neon snake with phone D-Pad
              </div>
            </div>
          </button>

          {WEB_GAMES.map((game, i) => {
            const idx = i + 1;
            const focused = hubFocus === idx;
            const isNative = Boolean(game.nativeGameId);
            return (
              <button
                key={game.id}
                type="button"
                onClick={() => activateHubItem(idx)}
                className={`flex flex-col items-start justify-between rounded-3xl border bg-gradient-to-br p-5 text-left transition-all duration-200 ${game.accent} ${
                  focused
                    ? 'scale-[1.03] border-white ring-2 ring-white shadow-2xl'
                    : 'opacity-85 hover:opacity-100'
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-black/45">
                    {renderGameIcon(game.id, game.url, isNative, game.iconUrl)}
                  </div>
                  <span className="rounded-full bg-black/45 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-200">
                    {isNative ? game.profile : `Web · ${game.profile}`}
                  </span>
                </div>
                <div className="mt-5">
                  <div className="text-lg font-semibold text-white">{game.title}</div>
                  <div className="mt-0.5 text-xs text-zinc-300">{game.subtitle}</div>
                </div>
              </button>
            );
          })}
        </div>

        <p className="text-center text-xs text-zinc-400">
          Use phone D-Pad or arrow keys to pick a game · Press OK to launch
        </p>
      </div>
    );
  }

  return (
    <div key="snake" className="yuno-view-enter flex h-full w-full flex-col items-center justify-center bg-[#0A0A0C] px-8 py-6 text-white">
      <div className="mb-5 flex w-full max-w-xl items-center justify-between">
        <button
          type="button"
          onClick={() => setMode('hub')}
          className="flex items-center gap-2 rounded-full border border-white/10 bg-[#141418] px-4 py-2 text-sm font-medium text-zinc-200 hover:border-[#FF0033]/50 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Arcade Hub</span>
        </button>

        <div className="flex items-center gap-2 text-lg font-semibold">
          <Gamepad2 className="h-5 w-5 text-[#FF0033]" />
          <span>TV Arcade</span>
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
        className="relative grid aspect-square h-[min(74vh,74vw)] overflow-hidden rounded-3xl border border-white/15 bg-[#111116] p-2 shadow-2xl"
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
          <div className="yuno-backdrop-in absolute inset-0 flex flex-col items-center justify-center bg-black/80 backdrop-blur-sm">
            <div className="yuno-modal-in flex flex-col items-center">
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
          </div>
        )}
      </div>

      <p className="mt-4 text-xs text-zinc-400">
        Control with TV Remote D-Pad on your phone or arrow keys
      </p>
    </div>
  );
}
