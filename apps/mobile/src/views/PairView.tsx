import { useState, type FormEvent } from 'react';
import { ArrowRight } from 'lucide-react';

interface PairViewProps {
  busy: boolean;
  error: string | null;
  onPair: (code: string, deviceName?: string) => Promise<boolean>;
}

export function PairView({ busy, error, onPair }: PairViewProps) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (code.trim().length < 4 || busy) return;
    await onPair(code.trim(), name.trim() || undefined);
  };

  return (
    <div className="relative flex min-h-full flex-col items-center justify-center overflow-hidden bg-[#0A0A0C] px-6 py-10">
      {/* Subtle top cinema glow */}
      <div
        className="pointer-events-none absolute -top-36 h-72 w-72 rounded-full opacity-20 blur-[110px]"
        style={{ background: 'radial-gradient(circle, #FF0033 0%, transparent 70%)' }}
      />

      <div className="relative z-10 w-full max-w-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-white/10 bg-[#141418]">
            <svg viewBox="0 0 28 20" className="h-5 w-7" aria-hidden="true">
              <rect width="28" height="20" rx="5.5" fill="#FF0033" />
              <polygon points="11.5,5.5 11.5,14.5 19,10" fill="#FFFFFF" />
            </svg>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-white">
                YouTube
              </h1>
              <span className="rounded-md border border-white/10 bg-[#141418] px-1.5 py-0.5 text-[10px] font-medium tracking-wider text-zinc-400">
                YUNO UI
              </span>
            </div>
            <p className="text-sm text-zinc-400">Entertainment, in sync.</p>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="mt-8 rounded-3xl border border-white/10 bg-[#141418] p-6 shadow-2xl"
        >
          <h2 className="text-lg font-medium text-white">Connect to your TV</h2>
          <p className="mt-1 text-sm text-zinc-400">
            Enter the 6-character code shown on your TV screen, or scan the TV QR code with your camera.
          </p>

          <div className="mt-6">
            <label className="block text-xs font-medium uppercase tracking-wider text-zinc-400">
              TV Code
            </label>
            <input
              type="text"
              value={code}
              onChange={(e) =>
                setCode(
                  e.target.value
                    .toUpperCase()
                    .replace(/[^A-Z0-9]/g, '')
                    .slice(0, 6),
                )
              }
              placeholder="ABC123"
              autoComplete="off"
              autoCapitalize="characters"
              className="mt-2 w-full rounded-2xl border border-white/10 bg-[#0A0A0C] px-4 py-3.5 text-center font-mono text-2xl font-semibold tracking-[0.28em] text-white placeholder:text-zinc-600 focus:border-[#FF0033] focus:outline-none"
            />
          </div>

          <div className="mt-4">
            <label className="block text-xs font-medium uppercase tracking-wider text-zinc-400">
              Device Name (optional)
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="My Phone"
              maxLength={40}
              className="mt-2 w-full rounded-2xl border border-white/10 bg-[#0A0A0C] px-4 py-3 text-sm text-white placeholder:text-zinc-600 focus:border-[#FF0033] focus:outline-none"
            />
          </div>

          {error && (
            <div className="mt-4 rounded-xl border border-[#FF0033]/35 bg-[#FF0033]/10 px-3.5 py-2.5 text-sm text-red-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy || code.trim().length < 4}
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#FF0033] px-5 py-3.5 text-base font-medium text-white shadow-lg shadow-[#FF0033]/20 transition hover:bg-[#FF2A4B] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span>{busy ? 'Connecting…' : 'Connect to TV'}</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>

        <p className="mt-6 text-center text-xs text-zinc-500">
          Made with care by Hanova.
        </p>
      </div>
    </div>
  );
}
