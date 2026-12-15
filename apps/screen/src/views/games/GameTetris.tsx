import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Blocks, RotateCcw, Trophy } from 'lucide-react';
import type { NativeGameProps } from './types';

const COLS = 14;
const ROWS = 20;

const SHAPES: Array<{ matrix: number[][]; color: string }> = [
  { matrix: [[1, 1, 1, 1]], color: 'bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.5)]' },
  { matrix: [[1, 1], [1, 1]], color: 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.5)]' },
  { matrix: [[0, 1, 0], [1, 1, 1]], color: 'bg-violet-400 shadow-[0_0_8px_rgba(167,139,250,0.5)]' },
  { matrix: [[0, 1, 1], [1, 1, 0]], color: 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.5)]' },
  { matrix: [[1, 1, 0], [0, 1, 1]], color: 'bg-[#FF0033] shadow-[0_0_8px_rgba(255,0,51,0.5)]' },
  { matrix: [[1, 0, 0], [1, 1, 1]], color: 'bg-sky-500 shadow-[0_0_8px_rgba(14,165,233,0.5)]' },
  { matrix: [[0, 0, 1], [1, 1, 1]], color: 'bg-orange-400 shadow-[0_0_8px_rgba(251,146,60,0.5)]' },
];

type Piece = { x: number; y: number; matrix: number[][]; color: string };
type Grid = Array<Array<string | null>>;

function emptyGrid(): Grid {
  return Array.from({ length: ROWS }, () => Array<string | null>(COLS).fill(null));
}

function randomPiece(): Piece {
  const s = SHAPES[Math.floor(Math.random() * SHAPES.length)];
  return {
    x: Math.floor((COLS - s.matrix[0].length) / 2),
    y: 0,
    matrix: s.matrix.map((r) => [...r]),
    color: s.color,
  };
}

function rotateMatrix(matrix: number[][]): number[][] {
  const rows = matrix.length;
  const cols = matrix[0].length;
  const res: number[][] = Array.from({ length: cols }, () => Array(rows).fill(0));
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      res[c][rows - 1 - r] = matrix[r][c];
    }
  }
  return res;
}

function collides(grid: Grid, piece: Piece, dx = 0, dy = 0, mat = piece.matrix): boolean {
  for (let r = 0; r < mat.length; r += 1) {
    for (let c = 0; c < mat[r].length; c += 1) {
      if (!mat[r][c]) continue;
      const nx = piece.x + c + dx;
      const ny = piece.y + r + dy;
      if (nx < 0 || nx >= COLS || ny >= ROWS) return true;
      if (ny >= 0 && grid[ny][nx] !== null) return true;
    }
  }
  return false;
}

export function GameTetris({ lastDpad, lastGameInput, onBack }: NativeGameProps) {
  const [grid, setGrid] = useState<Grid>(() => emptyGrid());
  const [piece, setPiece] = useState<Piece>(() => randomPiece());
  const [nextPiece, setNextPiece] = useState<Piece>(() => randomPiece());
  const [score, setScore] = useState(0);
  const [lines, setLines] = useState(0);
  const [best, setBest] = useState<number>(() => {
    try {
      return Number(localStorage.getItem('yuno_tetris_best') || 0) || 0;
    } catch {
      return 0;
    }
  });
  const [gameOver, setGameOver] = useState(false);

  const gridRef = useRef(grid);
  gridRef.current = grid;
  const pieceRef = useRef(piece);
  pieceRef.current = piece;
  const nextRef = useRef(nextPiece);
  nextRef.current = nextPiece;

  const lastDpadSeqRef = useRef<number>(lastDpad?.seq ?? 0);
  const lastInputSeqRef = useRef<number>(lastGameInput?.seq ?? 0);

  const reset = useCallback(() => {
    setGrid(emptyGrid());
    setPiece(randomPiece());
    setNextPiece(randomPiece());
    setScore(0);
    setLines(0);
    setGameOver(false);
  }, []);

  const lockAndSpawn = useCallback(
    (curPiece: Piece) => {
      const nextGrid = gridRef.current.map((r) => [...r]);
      for (let r = 0; r < curPiece.matrix.length; r += 1) {
        for (let c = 0; c < curPiece.matrix[r].length; c += 1) {
          if (!curPiece.matrix[r][c]) continue;
          const gy = curPiece.y + r;
          const gx = curPiece.x + c;
          if (gy >= 0 && gy < ROWS && gx >= 0 && gx < COLS) {
            nextGrid[gy][gx] = curPiece.color;
          }
        }
      }

      let cleared = 0;
      const filtered = nextGrid.filter((row) => {
        const full = row.every((cell) => cell !== null);
        if (full) cleared += 1;
        return !full;
      });
      while (filtered.length < ROWS) {
        filtered.unshift(Array<string | null>(COLS).fill(null));
      }

      setGrid(filtered);
      if (cleared > 0) {
        const pts = [0, 100, 300, 500, 800][cleared] ?? cleared * 200;
        setLines((l) => l + cleared);
        setScore((s) => {
          const nextScore = s + pts;
          if (nextScore > best) {
            setBest(nextScore);
            try {
              localStorage.setItem('yuno_tetris_best', String(nextScore));
            } catch {
              // ignore
            }
          }
          return nextScore;
        });
      }

      const spawned = nextRef.current;
      const upcoming = randomPiece();
      if (collides(filtered, spawned)) {
        setGameOver(true);
      } else {
        setPiece(spawned);
        setNextPiece(upcoming);
      }
    },
    [best],
  );

  const move = useCallback(
    (dx: number, dy: number) => {
      if (gameOver) return false;
      const cur = pieceRef.current;
      if (!collides(gridRef.current, cur, dx, dy)) {
        setPiece({ ...cur, x: cur.x + dx, y: cur.y + dy });
        return true;
      }
      if (dy > 0) {
        lockAndSpawn(cur);
      }
      return false;
    },
    [gameOver, lockAndSpawn],
  );

  const rotate = useCallback(() => {
    if (gameOver) return;
    const cur = pieceRef.current;
    const rotated = rotateMatrix(cur.matrix);
    for (const kick of [0, -1, 1, -2, 2]) {
      if (!collides(gridRef.current, cur, kick, 0, rotated)) {
        setPiece({ ...cur, x: cur.x + kick, matrix: rotated });
        return;
      }
    }
  }, [gameOver]);

  const hardDrop = useCallback(() => {
    if (gameOver) return;
    const cur = pieceRef.current;
    let dropY = 0;
    while (!collides(gridRef.current, cur, 0, dropY + 1)) {
      dropY += 1;
    }
    lockAndSpawn({ ...cur, y: cur.y + dropY });
  }, [gameOver, lockAndSpawn]);

  useEffect(() => {
    if (gameOver) return;
    const speed = Math.max(160, 620 - Math.floor(lines / 5) * 45);
    const id = window.setInterval(() => {
      move(0, 1);
    }, speed);
    return () => window.clearInterval(id);
  }, [gameOver, lines, move]);

  useEffect(() => {
    if (!lastDpad || lastDpad.seq === lastDpadSeqRef.current) return;
    lastDpadSeqRef.current = lastDpad.seq;
    if (lastDpad.key === 'back') onBack();
    else if (lastDpad.key === 'enter') {
      if (gameOver) reset();
      else hardDrop();
    } else if (lastDpad.key === 'left') move(-1, 0);
    else if (lastDpad.key === 'right') move(1, 0);
    else if (lastDpad.key === 'down') move(0, 1);
    else if (lastDpad.key === 'up') rotate();
  }, [gameOver, hardDrop, lastDpad, move, onBack, reset, rotate]);

  useEffect(() => {
    if (!lastGameInput || lastGameInput.seq === lastInputSeqRef.current) return;
    lastInputSeqRef.current = lastGameInput.seq;
    if (lastGameInput.kind === 'smart_action') {
      if (gameOver) reset();
      else hardDrop();
      return;
    }
    if (lastGameInput.kind === 'key' && lastGameInput.action !== 'up') {
      const k = lastGameInput.code || lastGameInput.key;
      if (k === 'ArrowLeft' || k === 'KeyA') move(-1, 0);
      else if (k === 'ArrowRight' || k === 'KeyD') move(1, 0);
      else if (k === 'ArrowDown' || k === 'KeyS') move(0, 1);
      else if (k === 'ArrowUp' || k === 'KeyW' || k === 'KeyX' || k === 'KeyZ') rotate();
      else if (k === 'Space' || k === ' ') hardDrop();
      else if (k === 'Enter' && gameOver) reset();
      else if (k === 'Escape') onBack();
    }
  }, [gameOver, hardDrop, lastGameInput, move, onBack, reset, rotate]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'a') {
        e.preventDefault();
        move(-1, 0);
      } else if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'd') {
        e.preventDefault();
        move(1, 0);
      } else if (e.key === 'ArrowDown' || e.key.toLowerCase() === 's') {
        e.preventDefault();
        move(0, 1);
      } else if (e.key === 'ArrowUp' || e.key.toLowerCase() === 'w') {
        e.preventDefault();
        rotate();
      } else if (e.key === ' ') {
        e.preventDefault();
        if (gameOver) reset();
        else hardDrop();
      } else if (e.key === 'Escape' || e.key === 'Backspace') {
        e.preventDefault();
        onBack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [gameOver, hardDrop, move, onBack, reset, rotate]);

  const renderedGrid = grid.map((r) => [...r]);
  for (let r = 0; r < piece.matrix.length; r += 1) {
    for (let c = 0; c < piece.matrix[r].length; c += 1) {
      if (!piece.matrix[r][c]) continue;
      const gy = piece.y + r;
      const gx = piece.x + c;
      if (gy >= 0 && gy < ROWS && gx >= 0 && gx < COLS) {
        renderedGrid[gy][gx] = piece.color;
      }
    }
  }

  return (
    <div className="flex h-full w-full flex-col items-center justify-center bg-[#0A0A0C] px-8 py-6 text-white">
      <div className="mb-4 flex w-full max-w-4xl items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-2 rounded-full border border-white/10 bg-[#141418] px-4 py-2 text-sm font-medium text-zinc-200 hover:border-[#FF0033]/50 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Arcade</span>
        </button>

        <div className="flex items-center gap-2 text-lg font-semibold">
          <Blocks className="h-5 w-5 text-sky-400" />
          <span>Tetris</span>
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

      <div className="flex items-stretch gap-8">
        <div
          className="relative grid h-[min(80vh,740px)] aspect-[14/20] overflow-hidden rounded-3xl border border-white/15 bg-[#111116] p-2.5 shadow-2xl"
          style={{
            gridTemplateColumns: `repeat(${COLS}, minmax(0, 1fr))`,
            gridTemplateRows: `repeat(${ROWS}, minmax(0, 1fr))`,
          }}
        >
          {renderedGrid.flatMap((row, r) =>
            row.map((cell, c) => (
              <div
                key={`${r}-${c}`}
                className={`m-[1px] rounded-[3px] ${cell ?? 'bg-[#17171E]'}`}
              />
            )),
          )}

          {gameOver && (
            <div className="yuno-backdrop-in absolute inset-0 flex flex-col items-center justify-center bg-black/80 backdrop-blur-sm">
              <div className="yuno-modal-in flex flex-col items-center">
                <div className="text-3xl font-bold text-white">Game Over</div>
                <div className="mt-2 font-mono text-base text-zinc-300">
                  Score: {score} · Lines: {lines}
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

        <div className="hidden w-56 flex-col justify-between rounded-3xl border border-white/10 bg-[#141418] p-5 sm:flex">
          <div>
            <div className="text-xs font-semibold uppercase tracking-widest text-zinc-400">
              Next Piece
            </div>
            <div className="mt-3 grid grid-cols-4 gap-1.5 rounded-2xl bg-[#0D0D12] p-4">
              {Array.from({ length: 16 }).map((_, idx) => {
                const r = Math.floor(idx / 4);
                const c = idx % 4;
                const filled = nextPiece.matrix[r]?.[c] === 1;
                return (
                  <div
                    key={idx}
                    className={`aspect-square rounded-[4px] ${
                      filled ? nextPiece.color : 'bg-transparent'
                    }`}
                  />
                );
              })}
            </div>
          </div>

          <div className="space-y-4 border-t border-white/10 pt-4 font-mono">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-zinc-400">Score</div>
              <div className="mt-0.5 text-2xl font-bold text-white">{score}</div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-zinc-400">Lines</div>
                <div className="mt-0.5 text-lg font-bold text-white">{lines}</div>
              </div>
              <div>
                <div className="text-[11px] uppercase tracking-wider text-zinc-400">Level</div>
                <div className="mt-0.5 text-lg font-bold text-sky-400">
                  {1 + Math.floor(lines / 5)}
                </div>
              </div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wider text-zinc-400">Best</div>
              <div className="mt-0.5 text-lg font-bold text-amber-400">{best}</div>
            </div>
          </div>
        </div>
      </div>

      <p className="mt-4 text-xs text-zinc-400">
        Up/X: Rotate · Space: Drop · Left/Right: Move · Back: Exit
      </p>
    </div>
  );
}
