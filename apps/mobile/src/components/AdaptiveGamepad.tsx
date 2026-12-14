import { useRef, useState, type PointerEvent } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Gamepad2,
  Home,
  MousePointerClick,
  Undo2,
} from 'lucide-react';
import type { GamepadProfile } from '@yuno/protocol';

export interface GameInputEvent {
  kind: 'key' | 'pointer_move' | 'pointer_click';
  action?: 'down' | 'up' | 'tap';
  key?: string;
  code?: string;
  dx?: number;
  dy?: number;
  button?: 'left' | 'right';
}

interface AdaptiveGamepadProps {
  profile: GamepadProfile;
  onChangeProfile: (profile: GamepadProfile) => void;
  onGameInput: (input: GameInputEvent) => void;
  onDpad: (key: 'up' | 'down' | 'left' | 'right' | 'enter' | 'back') => void;
  onExitHome: () => void;
}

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
  onChangeProfile,
  onGameInput,
  onDpad,
  onExitHome,
}: AdaptiveGamepadProps) {
  const [pressedKeys, setPressedKeys] = useState<Record<string, boolean>>({});
  const lastTouchRef = useRef<{ x: number; y: number } | null>(null);
  const movedRef = useRef(false);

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
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-3.5 rounded-[32px] border border-white/10 bg-gradient-to-b from-[#18181E] to-[#101014] p-4 shadow-[0_24px_60px_rgba(0,0,0,0.7)] select-none touch-none">
      {/* Top Bar: Mode indicator + Profile Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-white">
          <Gamepad2 className="h-4 w-4 text-emerald-400" />
          <span>Adaptive Gamepad</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onGameInput({ kind: 'key', action: 'tap', key: 'Escape', code: 'Escape' })}
            className="yuno-press flex items-center gap-1 rounded-xl border border-white/10 bg-[#202027] px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 hover:text-white"
          >
            <Undo2 className="h-3.5 w-3.5" />
            <span>Esc</span>
          </button>
          <button
            type="button"
            onClick={onExitHome}
            className="yuno-press flex items-center gap-1 rounded-xl border border-white/10 bg-[#202027] px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 hover:text-white"
          >
            <Home className="h-3.5 w-3.5" />
            <span>Home</span>
          </button>
        </div>
      </div>

      {/* Profile Selector Pills */}
      <div className="flex gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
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
              className={`yuno-press shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                active
                  ? 'bg-[#FF0033] text-white shadow-md shadow-[#FF0033]/25'
                  : 'border border-white/10 bg-[#1B1B22] text-zinc-300 hover:text-white'
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      {/* Layout 1: Trackpad */}
      {profile === 'trackpad' && (
        <div className="flex flex-1 flex-col gap-3">
          <div
            onPointerDown={(e) => {
              lastTouchRef.current = { x: e.clientX, y: e.clientY };
              movedRef.current = false;
            }}
            onPointerMove={(e) => {
              if (!lastTouchRef.current) return;
              const dx = (e.clientX - lastTouchRef.current.x) * 1.6;
              const dy = (e.clientY - lastTouchRef.current.y) * 1.6;
              if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
                movedRef.current = true;
                lastTouchRef.current = { x: e.clientX, y: e.clientY };
                onGameInput({ kind: 'pointer_move', dx, dy });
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
            className="flex min-h-[210px] flex-1 flex-col items-center justify-center rounded-3xl border border-white/10 bg-[#14141A] text-zinc-500"
          >
            <MousePointerClick className="h-7 w-7 text-zinc-400" />
            <span className="mt-2 text-xs">Drag to move cursor · Tap to click</span>
          </div>

          <div className="grid grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => {
                vibrateTap();
                onGameInput({ kind: 'pointer_click', button: 'left' });
              }}
              className="yuno-press rounded-2xl border border-white/10 bg-[#202027] py-3 text-xs font-medium text-white"
            >
              Left Click
            </button>
            <button
              type="button"
              onClick={() => {
                vibrateTap();
                onGameInput({ kind: 'pointer_click', button: 'right' });
              }}
              className="yuno-press rounded-2xl border border-white/10 bg-[#202027] py-3 text-xs font-medium text-zinc-200"
            >
              Right Click
            </button>
            <button
              type="button"
              {...holdProps(' ', 'Space')}
              className="yuno-press rounded-2xl border border-white/10 bg-[#202027] py-3 text-xs font-medium text-zinc-200"
            >
              Space
            </button>
            <button
              type="button"
              {...holdProps('Enter', 'Enter')}
              className="yuno-press rounded-2xl border border-white/10 bg-[#202027] py-3 text-xs font-medium text-zinc-200"
            >
              Enter
            </button>
          </div>
        </div>
      )}

      {/* Layout 2: Racing */}
      {profile === 'racing' && (
        <div className="grid flex-1 grid-cols-2 items-center gap-4 py-2">
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              {...holdProps('ArrowLeft', 'ArrowLeft')}
              className={`flex h-28 items-center justify-center rounded-3xl border transition ${
                pressedKeys.ArrowLeft
                  ? 'border-[#FF0033] bg-[#FF0033]/25 text-white'
                  : 'border-white/10 bg-[#202027] text-zinc-200'
              }`}
              aria-label="Steer Left"
            >
              <ChevronLeft className="h-9 w-9" />
            </button>
            <button
              type="button"
              {...holdProps('ArrowRight', 'ArrowRight')}
              className={`flex h-28 items-center justify-center rounded-3xl border transition ${
                pressedKeys.ArrowRight
                  ? 'border-[#FF0033] bg-[#FF0033]/25 text-white'
                  : 'border-white/10 bg-[#202027] text-zinc-200'
              }`}
              aria-label="Steer Right"
            >
              <ChevronRight className="h-9 w-9" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              {...holdProps('ArrowDown', 'ArrowDown')}
              className={`flex h-28 flex-col items-center justify-center rounded-3xl border text-xs font-semibold transition ${
                pressedKeys.ArrowDown
                  ? 'border-amber-400 bg-amber-500/25 text-white'
                  : 'border-white/10 bg-[#202027] text-zinc-200'
              }`}
            >
              <span>BRAKE</span>
            </button>
            <button
              type="button"
              {...holdProps('ArrowUp', 'ArrowUp')}
              className={`flex h-28 flex-col items-center justify-center rounded-3xl border text-xs font-semibold transition ${
                pressedKeys.ArrowUp
                  ? 'border-emerald-400 bg-emerald-500/25 text-white'
                  : 'border-white/10 bg-[#202027] text-emerald-300'
              }`}
            >
              <span>GAS</span>
            </button>
          </div>
        </div>
      )}

      {/* Layout 3: Platformer / Arcade / D-Pad */}
      {(profile === 'platformer' || profile === 'arcade' || profile === 'dpad') && (
        <div className="flex flex-1 flex-col items-center justify-between gap-4 py-1 sm:flex-row">
          {/* Left: Holdable 4-way D-Pad */}
          <div className="relative flex h-44 w-44 shrink-0 items-center justify-center rounded-full border border-white/10 bg-[#202027] shadow-inner">
            <button
              type="button"
              {...(profile === 'dpad'
                ? { onClick: () => { vibrateTap(); onDpad('up'); } }
                : holdProps('ArrowUp', 'ArrowUp'))}
              className={`absolute inset-x-0 top-1.5 mx-auto flex h-12 w-14 items-center justify-center rounded-full transition ${
                pressedKeys.ArrowUp ? 'bg-[#FF0033]/30 text-white' : 'text-zinc-300'
              }`}
              aria-label="Up"
            >
              <ChevronUp className="h-7 w-7" />
            </button>
            <button
              type="button"
              {...(profile === 'dpad'
                ? { onClick: () => { vibrateTap(); onDpad('down'); } }
                : holdProps('ArrowDown', 'ArrowDown'))}
              className={`absolute inset-x-0 bottom-1.5 mx-auto flex h-12 w-14 items-center justify-center rounded-full transition ${
                pressedKeys.ArrowDown ? 'bg-[#FF0033]/30 text-white' : 'text-zinc-300'
              }`}
              aria-label="Down"
            >
              <ChevronDown className="h-7 w-7" />
            </button>
            <button
              type="button"
              {...(profile === 'dpad'
                ? { onClick: () => { vibrateTap(); onDpad('left'); } }
                : holdProps('ArrowLeft', 'ArrowLeft'))}
              className={`absolute inset-y-0 left-1.5 my-auto flex h-14 w-12 items-center justify-center rounded-full transition ${
                pressedKeys.ArrowLeft ? 'bg-[#FF0033]/30 text-white' : 'text-zinc-300'
              }`}
              aria-label="Left"
            >
              <ChevronLeft className="h-7 w-7" />
            </button>
            <button
              type="button"
              {...(profile === 'dpad'
                ? { onClick: () => { vibrateTap(); onDpad('right'); } }
                : holdProps('ArrowRight', 'ArrowRight'))}
              className={`absolute inset-y-0 right-1.5 my-auto flex h-14 w-12 items-center justify-center rounded-full transition ${
                pressedKeys.ArrowRight ? 'bg-[#FF0033]/30 text-white' : 'text-zinc-300'
              }`}
              aria-label="Right"
            >
              <ChevronRight className="h-7 w-7" />
            </button>
            <div className="h-12 w-12 rounded-full border border-white/10 bg-[#18181E]" />
          </div>

          {/* Right: Action Buttons */}
          {profile === 'dpad' ? (
            <div className="flex w-full max-w-[200px] flex-col gap-2.5">
              <button
                type="button"
                onClick={() => {
                  vibrateTap();
                  onDpad('enter');
                }}
                className="yuno-press rounded-2xl bg-[#FF0033] py-4 text-sm font-semibold text-white shadow-lg shadow-[#FF0033]/25"
              >
                OK / START
              </button>
              <button
                type="button"
                onClick={() => {
                  vibrateTap();
                  onDpad('back');
                }}
                className="yuno-press rounded-2xl border border-white/10 bg-[#202027] py-3 text-xs font-medium text-zinc-200"
              >
                BACK
              </button>
            </div>
          ) : (
            <div className="grid w-full max-w-[220px] grid-cols-2 gap-3">
              <button
                type="button"
                {...holdProps(' ', 'Space')}
                className={`flex h-20 flex-col items-center justify-center rounded-2xl border text-xs font-bold transition ${
                  pressedKeys.Space
                    ? 'border-[#FF0033] bg-[#FF0033] text-white'
                    : 'border-[#FF0033]/40 bg-[#FF0033]/20 text-white'
                }`}
              >
                <span>{profile === 'arcade' ? 'FIRE' : 'JUMP'}</span>
                <span className="mt-0.5 text-[10px] font-normal text-zinc-300">Space</span>
              </button>

              <button
                type="button"
                {...holdProps(
                  profile === 'arcade' ? 'x' : 'z',
                  profile === 'arcade' ? 'KeyX' : 'KeyZ',
                )}
                className={`flex h-20 flex-col items-center justify-center rounded-2xl border text-xs font-bold transition ${
                  pressedKeys.KeyX || pressedKeys.KeyZ
                    ? 'border-emerald-400 bg-emerald-500 text-white'
                    : 'border-white/15 bg-[#202027] text-zinc-100'
                }`}
              >
                <span>{profile === 'arcade' ? 'SPECIAL' : 'ACTION'}</span>
                <span className="mt-0.5 text-[10px] font-normal text-zinc-400">
                  {profile === 'arcade' ? 'X' : 'Z'}
                </span>
              </button>

              <button
                type="button"
                {...holdProps('Enter', 'Enter')}
                className="yuno-press col-span-2 rounded-2xl border border-white/10 bg-[#202027] py-2.5 text-xs font-semibold text-zinc-200"
              >
                START (Enter)
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
