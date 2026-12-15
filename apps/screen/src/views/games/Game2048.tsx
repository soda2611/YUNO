import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Grid2x2, RotateCcw, Trophy } from 'lucide-react';
import type { NativeGameProps } from './types';

type Board = number[][];

const TILE_STYLES: Record<number, string> = {
  0: 'bg-[#18181F] text-transparent border-white/5',
  2: 'bg-[#22222C] text-zinc-100 border-white/10',
  4: 'bg-[#2B2B38] text-white border-white/15',
  8: 'bg-amber-600/80 text-white border-amber-400/40',
  16: 'bg-orange-600/85 text-white border-orange-400/40',
  32: 'bg-rose-600/90 text-white border-rose-400/40',
  64: 'bg-[#FF0033] text-white border-[#FF4D6D]/60 shadow-[0_0_16px_rgba(255,0,51,0.35)]',
  128: 'bg-amber-500 text-black border-amber-300 shadow-[0_0_18px_rgba(245,158,11,0.4)]',
  256: 'bg-yellow-400 text-black border-yellow-200 shadow-[0_0_20px_rgba(250,204,21,0.45)]',
  512: 'bg-emerald-400 text-black border-emerald-200 shadow-[0_0_22px_rgba(52,211,153,0.45)]',
  1024: 'bg-sky-400 text-black border-sky-200 shadow-[0_0_24px_rgba(56,189,248,0.5)]',
  2048: 'bg-white text-black border-white shadow-[0_0_28px_rgba(255,255,255,0.6)]',
};

function createEmptyBoard(): Board {
  return Array.from({ length: 4 }, () => [0, 0, 0, 0]);
}

function addRandomTile(board: Board): Board {
  const empty: Array<[number, number]> = [];
  for (let r = 0; r < 4; r += 1) {
    for (let c = 0; c < 4; c += 1) {
      if (board[r][c] === 0) empty.push([r, c]);
    }
  }
  if (empty.length === 0) return board;
  const [r, c] = empty[Math.floor(Math.random() * empty.length)];
  const next = board.map((row) => [...row]);
  next[r][c] = Math.random() < 0.9 ? 2 : 4;
  return next;
}

function createInitialBoard(): Board {
  return addRandomTile(addRandomTile(createEmptyBoard()));
}

function slideRowLeft(row: number[]): { row: number[]; gained: number; moved: boolean } {
  const nonZero = row.filter((v) => v !== 0);
  const merged: number[] = [];
  let gained = 0;
  for (let i = 0; i < nonZero.length; i += 1) {
    if (i + 1 < nonZero.length && nonZero[i] === nonZero[i + 1]) {
      const val = nonZero[i] * 2;
      merged.push(val);
      gained += val;
      i += 1;
    } else {
      merged.push(nonZero[i]);
    }
  }
  while (merged.length < 4) merged.push(0);
  const moved = merged.some((v, idx) => v !== row[idx]);
  return { row: merged, gained, moved };
}

function rotateClockwise(board: Board): Board {
  const next = createEmptyBoard();
  for (let r = 0; r < 4; r += 1) {
    for (let c = 0; c < 4; c += 1) {
      next[c][3 - r] = board[r][c];
    }
  }
  return next;
}

function moveBoard(
  board: Board,
  dir: 'left' | 'right' | 'up' | 'down',
): { board: Board; gained: number; moved: boolean } {
  const rotations = dir === 'left' ? 0 : dir === 'down' ? 1 : dir === 'right' ? 2 : 3;
  let working = board.map((r) => [...r]);
  for (let i = 0; i < rotations; i += 1) working = rotateClockwise(working);

  let totalGained = 0;
  let anyMoved = false;
  const slid = working.map((row) => {
    const res = slideRowLeft(row);
    totalGained += res.gained;
    if (res.moved) anyMoved = true;
    return res.row;
  });

  let restored = slid;
  for (let i = 0; i < (4 - rotations) % 4; i += 1) {
    restored = rotateClockwise(restored);
  }
  return { board: restored, gained: totalGained, moved: anyMoved };
}

function hasMovesLeft(board: Board): boolean {
  for (let r = 0; r < 4; r += 1) {
    for (let c = 0; c < 4; c += 1) {
      if (board[r][c] === 0) return true;
      if (r < 3 && board[r][c] === board[r + 1][c]) return true;
      if (c < 3 && board[r][c] === board[r][c + 1]) return true;
    }
  }
  return false;
}

export function Game2048({ lastDpad, lastGameInput, onBack }: NativeGameProps) {
  const [board, setBoard] = useState<Board>(() => createInitialBoard());
  const [score, setScore] = useState(0);
  const [best, setBest] = useState<number>(() => {
    try {
      return Number(localStorage.getItem('yuno_2048_best') || 0) || 0;
    } catch {
      return 0;
    }
  });
  const [gameOver, setGameOver] = useState(false);
  const lastDpadSeqRef = useRef<number>(lastDpad?.seq ?? 0);
  const lastInputSeqRef = useRef<number>(lastGameInput?.seq ?? 0);

  const reset = useCallback(() => {
    setBoard(createInitialBoard());
    setScore(0);
    setGameOver(false);
  }, []);

  const step = useCallback(
    (dir: 'left' | 'right' | 'up' | 'down') => {
      if (gameOver) return;
      setBoard((prev) => {
        const res = moveBoard(prev, dir);
        if (!res.moved) return prev;
        const withNew = addRandomTile(res.board);
        if (res.gained > 0) {
          setScore((s) => {
            const nextScore = s + res.gained;
            if (nextScore > best) {
              setBest(nextScore);
              try {
                localStorage.setItem('yuno_2048_best', String(nextScore));
              } catch {
                // ignore
              }
            }
            return nextScore;
          });
        }
        if (!hasMovesLeft(withNew)) {
          setGameOver(true);
        }
        return withNew;
      });
    },
    [best, gameOver],
  );

  useEffect(() => {
    if (!lastDpad || lastDpad.seq === lastDpadSeqRef.current) return;
    lastDpadSeqRef.current = lastDpad.seq;
    if (lastDpad.key === 'back') onBack();
    else if (lastDpad.key === 'enter' && gameOver) reset();
    else if (
      lastDpad.key === 'up' ||
      lastDpad.key === 'down' ||
      lastDpad.key === 'left' ||
      lastDpad.key === 'right'
    ) {
      step(lastDpad.key);
    }
  }, [gameOver, lastDpad, onBack, reset, step]);

  useEffect(() => {
    if (!lastGameInput || lastGameInput.seq === lastInputSeqRef.current) return;
    lastInputSeqRef.current = lastGameInput.seq;
    if (lastGameInput.kind === 'smart_action') {
      if (gameOver) reset();
      return;
    }
    if (lastGameInput.kind === 'key' && lastGameInput.action !== 'up') {
      const k = lastGameInput.code || lastGameInput.key;
      if (k === 'ArrowUp' || k === 'KeyW') step('up');
      else if (k === 'ArrowDown' || k === 'KeyS') step('down');
      else if (k === 'ArrowLeft' || k === 'KeyA') step('left');
      else if (k === 'ArrowRight' || k === 'KeyD') step('right');
      else if (k === 'Escape') onBack();
    }
  }, [gameOver, lastGameInput, onBack, reset, step]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowUp' || e.key.toLowerCase() === 'w') {
        e.preventDefault();
        step('up');
      } else if (e.key === 'ArrowDown' || e.key.toLowerCase() === 's') {
        e.preventDefault();
        step('down');
      } else if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'a') {
        e.preventDefault();
        step('left');
      } else if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'd') {
        e.preventDefault();
        step('right');
      } else if (e.key === 'Enter' && gameOver) {
        e.preventDefault();
        reset();
      } else if (e.key === 'Escape' || e.key === 'Backspace') {
        e.preventDefault();
        onBack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [gameOver, onBack, reset, step]);

  return (
    <div className="flex h-full w-full flex-col items-center justify-center bg-[#0A0A0C] px-8 py-6 text-white">
      <div className="mb-4 flex w-full max-w-2xl items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-2 rounded-full border border-white/10 bg-[#141418] px-4 py-2 text-sm font-medium text-zinc-200 hover:border-[#FF0033]/50 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Arcade</span>
        </button>

        <div className="flex items-center gap-2 text-xl font-semibold">
          <Grid2x2 className="h-5 w-5 text-amber-400" />
          <span>2048</span>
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

      <div className="relative grid aspect-square h-[min(74vh,74vw)] grid-cols-4 gap-3.5 rounded-3xl border border-white/15 bg-[#111116] p-4 shadow-2xl">
        {board.flat().map((val, idx) => (
          <div
            key={idx}
            className={`flex items-center justify-center rounded-2xl border font-mono text-2xl font-bold transition-all duration-150 ${
              TILE_STYLES[val] ?? 'bg-white text-black border-white'
            }`}
          >
            {val > 0 ? val : ''}
          </div>
        ))}

        {gameOver && (
          <div className="yuno-backdrop-in absolute inset-0 flex flex-col items-center justify-center rounded-3xl bg-black/80 backdrop-blur-sm">
            <div className="yuno-modal-in flex flex-col items-center">
              <div className="text-3xl font-bold text-white">No Moves Left</div>
              <div className="mt-2 font-mono text-base text-zinc-300">
                Final Score: {score}
              </div>
              <button
                type="button"
                onClick={reset}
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
        Slide tiles with phone D-Pad or arrow keys · Back to exit
      </p>
    </div>
  );
}
