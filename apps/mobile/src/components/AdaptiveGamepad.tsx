import { useEffect, useRef, useState, type PointerEvent } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Gamepad2,
  Home,
  MousePointerClick,
  Play,
  Undo2,
} from 'lucide-react';
import type { GamepadProfile } from '@yuno/protocol';

export interface GameInputEvent {
  kind: 'key' | 'pointer_move' | 'pointer_click' | 'smart_action';
  action?: 'down' | 'up' | 'tap';
  key?: string;
  code?: string;
  dx?: number;
  dy?: number;
  button?: 'left' | 'right';
}

interface AdaptiveGamepadProps {
  profile: GamepadProfile;
  gameId?: string | null;
  onChangeProfile: (profile: GamepadProfile) => void;
  onGameInput: (input: GameInputEvent) => void;
  onDpad: (key: 'up' | 'down' | 'left' | 'right' | 'enter' | 'back') => void;
  onExitHome: () => void;
}

const GAME_ACTION_META: Record<
  string,
  {
    title: string;
    primaryLabel?: string;
    primarySub?: string;
    secondaryLabel?: string;
    secondarySub?: string;
    secondaryKey?: [string, string];
  }
> = {
  flappy: {
    title: 'Flappy Bird',
    primaryLabel: 'FLAP',
    primarySub: 'Space',
    secondaryLabel: 'RESTART',
    secondarySub: 'Tap',
  },
  dino: {
    title: 'Dino Run',
    primaryLabel: 'JUMP',
    primarySub: 'Space',
    secondaryLabel: 'DUCK',
    secondarySub: 'Down',
    secondaryKey: ['ArrowDown', 'ArrowDown'],
  },
  tetris: {
    title: 'Tetris',
    primaryLabel: 'DROP',
    primarySub: 'Space',
    secondaryLabel: 'ROTATE',
    secondarySub: 'Up',
    secondaryKey: ['ArrowUp', 'ArrowUp'],
  },
  '2048': { title: '2048' },
  pacman: { title: 'Pac-Man' },
  agar: { title: 'Agar.io' },
  snake: { title: 'Arcade' },
};

const PROFILES: Array<{ id: GamepadProfile; label: string }> = [
  { id: 'platformer', label: 'Platformer' },
  { id: 'arcade', label: 'Arcade' },
  { id: 'racing', label: 'Racing' },
  { id: 'trackpad', label: 'Trackpad' },
  { id: 'dpad', label: 'D-Pad' },
];

function vibrateTap() {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(10);
    }
  } catch {
    // ignore
  }
}

export function AdaptiveGamepad({
  profile,
  gameId,
  onChangeProfile,
  onGameInput,
  onDpad,
  onExitHome,
}: AdaptiveGamepadProps) {
  const gameMeta = gameId ? GAME_ACTION_META[gameId] : undefined;
  const [pressedKeys, setPressedKeys] = useState<Record<string, boolean>>({});
  const lastTouchRef = useRef<{ x: number; y: number } | null>(null);
  const movedRef = useRef(false);
  const pendingDeltaRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const moveRafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (moveRafRef.current !== null) {
        window.cancelAnimationFrame(moveRafRef.current);
      }
    };
  }, []);

  const flushPointerMove = () => {
    moveRafRef.current = null;
    const { dx, dy } = pendingDeltaRef.current;
    pendingDeltaRef.current = { dx: 0, dy: 0 };
    if (Math.abs(dx) >= 0.5 || Math.abs(dy) >= 0.5) {
      onGameInput({
        kind: 'pointer_move',
        dx: Math.round(dx),
        dy: Math.round(dy),
      });
    }
  };

  const queuePointerMove = (dx: number, dy: number) => {
    pendingDeltaRef.current.dx += dx;
    pendingDeltaRef.current.dy += dy;
    if (moveRafRef.current === null) {
      moveRafRef.current = window.requestAnimationFrame(flushPointerMove);
    }
  };

  const sendKeyState = (key: string, code: string, action: 'down' | 'up') => {
    setPressedKeys((prev) => {
      if (Boolean(prev[code]) === (action === 'down')) return prev;
      return { ...prev, [code]: action === 'down' };
    });
    if (action === 'down') vibrateTap();
    onGameInput({ kind: 'key', action, key, code });
  };

  const holdProps = (key: string, code: string) => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      sendKeyState(key, code, 'down');
    },
    onPointerUp: (e: PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      sendKeyState(key, code, 'up');
    },
    onPointerCancel: () => sendKeyState(key, code, 'up'),
  });

  return (
    <div className="yuno-fade-in fixed inset-0 z-50 overflow-hidden bg-[#0A0A0C] select-none touch-none">
      {/* Rotated 90° clockwise landscape handheld controller inside portrait-locked app */}
      <div
        style={{
          width: '100dvh',
          height: '100vw',
          transformOrigin: '0 0',
          transform: 'translateX(100vw) rotate(90deg)',
        }}
        className="flex flex-col justify-between gap-2 overflow-hidden bg-gradient-to-b from-[#15151B] to-[#0A0A0C] px-4 py-2.5"
      >
        {/* Top Compact Bar: Profile Switcher + Esc / Home */}
        <div className="flex min-w-0 shrink-0 items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto no-scrollbar">
            <div className="flex shrink-0 items-center gap-1.5 pr-1 text-xs font-semibold text-white">
              <Gamepad2 className="h-4 w-4 text-emerald-400" />
              {gameMeta?.title && (
                <span className="text-[11px] font-semibold text-zinc-200">
                  {gameMeta.title}
                </span>
              )}
            </div>
            {PROFILES.map((p) => {
              const active = profile === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    vibrateTap();
                    onChangeProfile(p.id);
                  }}
                  className={`yuno-press shrink-0 rounded-full px-3 py-1 text-[11px] font-medium transition ${
                    active
                      ? 'bg-[#FF0033] text-white shadow-md shadow-[#FF0033]/25'
                      : 'border border-white/10 bg-[#18181E] text-zinc-300 hover:text-white'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                vibrateTap();
                onGameInput({ kind: 'smart_action' });
              }}
              className="yuno-press flex h-7 items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/20 px-2.5 text-[11px] font-semibold text-emerald-300"
              title="Auto-click Play / Start / Focus game"
            >
              <Play className="h-3 w-3 fill-current" />
              <span>Start</span>
            </button>
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                vibrateTap();
                onGameInput({ kind: 'key', action: 'tap', key: 'Escape', code: 'Escape' });
              }}
              className="yuno-press flex h-7 items-center gap-1 rounded-full border border-white/10 bg-[#18181E] px-2.5 text-[11px] font-medium text-zinc-200"
            >
              <Undo2 className="h-3 w-3" />
              <span>Esc</span>
            </button>
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                vibrateTap();
                onExitHome();
              }}
              className="yuno-press flex h-7 items-center gap-1 rounded-full border border-white/10 bg-[#18181E] px-2.5 text-[11px] font-medium text-zinc-200"
            >
              <Home className="h-3 w-3 text-[#FF0033]" />
              <span>Home</span>
            </button>
          </div>
        </div>

        {/* Layout 1: Ergonomic Landscape Trackpad */}
        {profile === 'trackpad' && (
          <div className="flex min-h-0 flex-1 items-stretch gap-3 overflow-hidden pb-1">
            <div
              onPointerDown={(e) => {
                lastTouchRef.current = { x: e.clientX, y: e.clientY };
                movedRef.current = false;
              }}
              onPointerMove={(e) => {
                if (!lastTouchRef.current) return;
                // Map portrait clientX/Y deltas to 90° clockwise landscape orientation
                const rawDx = e.clientX - lastTouchRef.current.x;
                const rawDy = e.clientY - lastTouchRef.current.y;
                const dx = rawDy * 1.8;
                const dy = -rawDx * 1.8;
                if (Math.abs(dx) > 0.8 || Math.abs(dy) > 0.8) {
                  movedRef.current = true;
                  lastTouchRef.current = { x: e.clientX, y: e.clientY };
                  queuePointerMove(dx, dy);
                }
              }}
              onPointerUp={() => {
                if (!movedRef.current) {
                  vibrateTap();
                  onGameInput({ kind: 'pointer_click', button: 'left' });
                }
                lastTouchRef.current = null;
              }}
              onPointerCancel={() => {
                lastTouchRef.current = null;
              }}
              className="flex flex-1 flex-col items-center justify-center rounded-3xl border border-white/10 bg-[#14141A] text-zinc-500"
            >
              <MousePointerClick className="h-8 w-8 text-zinc-400" />
              <span className="mt-2 text-xs">Drag to move · Tap to click</span>
            </div>

            <div className="grid w-36 shrink-0 grid-cols-1 gap-2">
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  vibrateTap();
                  onGameInput({ kind: 'pointer_click', button: 'left' });
                }}
                className="yuno-press rounded-2xl border border-white/10 bg-[#1C1C24] text-xs font-semibold text-white"
              >
                Left Click
              </button>
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  vibrateTap();
                  onGameInput({ kind: 'pointer_click', button: 'right' });
                }}
                className="yuno-press rounded-2xl border border-white/10 bg-[#1C1C24] text-xs font-medium text-zinc-200"
              >
                Right Click
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  {...holdProps(' ', 'Space')}
                  className="yuno-press rounded-2xl border border-white/10 bg-[#1C1C24] text-xs font-medium text-zinc-200"
                >
                  Space
                </button>
                <button
                  type="button"
                  {...holdProps('Enter', 'Enter')}
                  className="yuno-press rounded-2xl border border-white/10 bg-[#1C1C24] text-xs font-medium text-zinc-200"
                >
                  Enter
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Layout 2: Ergonomic Landscape Racing */}
        {profile === 'racing' && (
          <div className="flex min-h-0 flex-1 items-center justify-between gap-4 overflow-hidden px-1 pb-1">
            <div className="grid h-full max-h-[210px] w-[46%] grid-cols-2 gap-2.5">
              <button
                type="button"
                {...holdProps('ArrowLeft', 'ArrowLeft')}
                className={`flex h-full items-center justify-center rounded-3xl border transition ${
                  pressedKeys.ArrowLeft
                    ? 'border-[#FF0033] bg-[#FF0033]/30 text-white'
                    : 'border-white/10 bg-[#18181E] text-zinc-200'
                }`}
                aria-label="Steer Left"
              >
                <ChevronLeft className="h-12 w-12" />
              </button>
              <button
                type="button"
                {...holdProps('ArrowRight', 'ArrowRight')}
                className={`flex h-full items-center justify-center rounded-3xl border transition ${
                  pressedKeys.ArrowRight
                    ? 'border-[#FF0033] bg-[#FF0033]/30 text-white'
                    : 'border-white/10 bg-[#18181E] text-zinc-200'
                }`}
                aria-label="Steer Right"
              >
                <ChevronRight className="h-12 w-12" />
              </button>
            </div>

            <div className="grid h-full max-h-[210px] w-[46%] grid-cols-2 gap-2.5">
              <button
                type="button"
                {...holdProps('ArrowDown', 'ArrowDown')}
                className={`flex h-full items-center justify-center rounded-3xl border text-sm font-bold transition ${
                  pressedKeys.ArrowDown
                    ? 'border-amber-400 bg-amber-500/30 text-white'
                    : 'border-white/10 bg-[#18181E] text-zinc-200'
                }`}
              >
                BRAKE
              </button>
              <button
                type="button"
                {...holdProps('ArrowUp', 'ArrowUp')}
                className={`flex h-full items-center justify-center rounded-3xl border text-sm font-bold transition ${
                  pressedKeys.ArrowUp
                    ? 'border-emerald-400 bg-emerald-500/30 text-white'
                    : 'border-white/10 bg-[#18181E] text-emerald-300'
                }`}
              >
                GAS
              </button>
            </div>
          </div>
        )}

        {/* Layout 3: Ergonomic Two-Handed Landscape Controller (Platformer / Arcade / D-Pad) */}
        {(profile === 'platformer' || profile === 'arcade' || profile === 'dpad') && (
          <div className="flex min-h-0 flex-1 items-center justify-between gap-3 overflow-hidden px-1 pb-1">
            {/* Left Thumb: Large Ergonomic D-Pad */}
            <div className="relative flex aspect-square h-[min(210px,62vw)] w-[min(210px,62vw)] shrink-0 items-center justify-center rounded-full border border-white/10 bg-[#18181E] shadow-inner">
              <button
                type="button"
                {...(profile === 'dpad'
                  ? {
                      onPointerDown: (e) => {
                        e.preventDefault();
                        vibrateTap();
                        onDpad('up');
                      },
                    }
                  : holdProps('ArrowUp', 'ArrowUp'))}
                className={`absolute inset-x-0 top-1.5 mx-auto flex h-14 w-16 items-center justify-center rounded-full transition ${
                  pressedKeys.ArrowUp ? 'bg-[#FF0033]/35 text-white' : 'text-zinc-200'
                }`}
                aria-label="Up"
              >
                <ChevronUp className="h-8 w-8" />
              </button>
              <button
                type="button"
                {...(profile === 'dpad'
                  ? {
                      onPointerDown: (e) => {
                        e.preventDefault();
                        vibrateTap();
                        onDpad('down');
                      },
                    }
                  : holdProps('ArrowDown', 'ArrowDown'))}
                className={`absolute inset-x-0 bottom-1.5 mx-auto flex h-14 w-16 items-center justify-center rounded-full transition ${
                  pressedKeys.ArrowDown ? 'bg-[#FF0033]/35 text-white' : 'text-zinc-200'
                }`}
                aria-label="Down"
              >
                <ChevronDown className="h-8 w-8" />
              </button>
              <button
                type="button"
                {...(profile === 'dpad'
                  ? {
                      onPointerDown: (e) => {
                        e.preventDefault();
                        vibrateTap();
                        onDpad('left');
                      },
                    }
                  : holdProps('ArrowLeft', 'ArrowLeft'))}
                className={`absolute inset-y-0 left-1.5 my-auto flex h-16 w-14 items-center justify-center rounded-full transition ${
                  pressedKeys.ArrowLeft ? 'bg-[#FF0033]/35 text-white' : 'text-zinc-200'
                }`}
                aria-label="Left"
              >
                <ChevronLeft className="h-8 w-8" />
              </button>
              <button
                type="button"
                {...(profile === 'dpad'
                  ? {
                      onPointerDown: (e) => {
                        e.preventDefault();
                        vibrateTap();
                        onDpad('right');
                      },
                    }
                  : holdProps('ArrowRight', 'ArrowRight'))}
                className={`absolute inset-y-0 right-1.5 my-auto flex h-16 w-14 items-center justify-center rounded-full transition ${
                  pressedKeys.ArrowRight ? 'bg-[#FF0033]/35 text-white' : 'text-zinc-200'
                }`}
                aria-label="Right"
              >
                <ChevronRight className="h-8 w-8" />
              </button>
              <div className="h-14 w-14 rounded-full border border-white/10 bg-[#111115]" />
            </div>

            {/* Center: Start / Back Utility Pills */}
            <div className="flex flex-col items-center justify-end gap-2 self-end pb-2">
              {profile !== 'dpad' && (
                <button
                  type="button"
                  {...holdProps('Enter', 'Enter')}
                  className="yuno-press rounded-full border border-white/15 bg-[#1C1C24] px-5 py-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-200"
                >
                  Start
                </button>
              )}
            </div>

            {/* Right Thumb: Ergonomic Angled Action Buttons */}
            {profile === 'dpad' ? (
              <div className="flex h-full max-h-[200px] w-40 shrink-0 flex-col justify-center gap-2.5">
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    vibrateTap();
                    onDpad('enter');
                  }}
                  className="yuno-press flex-1 rounded-3xl bg-[#FF0033] text-sm font-semibold text-white shadow-lg shadow-[#FF0033]/25"
                >
                  OK / START
                </button>
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    vibrateTap();
                    onDpad('back');
                  }}
                  className="yuno-press h-14 rounded-2xl border border-white/10 bg-[#18181E] text-xs font-medium text-zinc-200"
                >
                  BACK
                </button>
              </div>
            ) : (
              <div className="flex h-full max-h-[210px] shrink-0 items-center gap-3 pr-1">
                <button
                  type="button"
                  {...(gameId === 'flappy'
                    ? {
                        onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
                          e.preventDefault();
                          vibrateTap();
                          onGameInput({ kind: 'smart_action' });
                        },
                      }
                    : holdProps(
                        gameMeta?.secondaryKey?.[0] ?? (profile === 'arcade' ? 'x' : 'z'),
                        gameMeta?.secondaryKey?.[1] ?? (profile === 'arcade' ? 'KeyX' : 'KeyZ'),
                      ))}
                  className={`mt-6 flex h-[min(86px,22vw)] w-[min(86px,22vw)] flex-col items-center justify-center rounded-full border text-xs font-bold transition ${
                    pressedKeys.KeyX || pressedKeys.KeyZ || pressedKeys.ArrowUp || pressedKeys.ArrowDown
                      ? 'border-emerald-400 bg-emerald-500 text-white'
                      : 'border-white/15 bg-[#18181E] text-zinc-100'
                  }`}
                >
                  <span>
                    {gameMeta?.secondaryLabel ?? (profile === 'arcade' ? 'SPECIAL' : 'ACTION')}
                  </span>
                  <span className="mt-0.5 text-[10px] font-normal text-zinc-400">
                    {gameMeta?.secondarySub ?? (profile === 'arcade' ? 'X' : 'Z')}
                  </span>
                </button>

                <button
                  type="button"
                  {...holdProps(' ', 'Space')}
                  className={`mb-6 flex h-[min(98px,25vw)] w-[min(98px,25vw)] flex-col items-center justify-center rounded-full border text-sm font-bold transition ${
                    pressedKeys.Space
                      ? 'border-[#FF0033] bg-[#FF0033] text-white'
                      : 'border-[#FF0033]/45 bg-[#FF0033]/20 text-white'
                  }`}
                >
                  <span>{gameMeta?.primaryLabel ?? (profile === 'arcade' ? 'FIRE' : 'JUMP')}</span>
                  <span className="mt-0.5 text-[10px] font-normal text-zinc-300">
                    {gameMeta?.primarySub ?? 'Space'}
                  </span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
