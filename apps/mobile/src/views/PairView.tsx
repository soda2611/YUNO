import { useState, type FormEvent } from 'react';
import { ArrowRight, Download, QrCode } from 'lucide-react';
import { QrScannerModal } from '../components/QrScannerModal';
import { usePwaInstall } from '../hooks/usePwaInstall';

interface PairViewProps {
  busy: boolean;
  error: string | null;
  defaultServerUrl?: string;
  onPair: (code: string, deviceName?: string, serverUrl?: string) => Promise<boolean>;
}

export function PairView({
  busy,
  error,
  defaultServerUrl = '',
  onPair,
}: PairViewProps) {
  const [code, setCode] = useState('');
  const [serverUrl, setServerUrl] = useState(defaultServerUrl);
  const [showCustomServer, setShowCustomServer] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const pwa = usePwaInstall();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (code.trim().length < 4 || busy) return;
    await onPair(
      code.trim(),
      undefined,
      serverUrl.trim() || undefined,
    );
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
            <svg viewBox="0 0 24 24" className="h-6 w-7" aria-hidden="true">
              <path
                fill="#FF0033"
                d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814z"
              />
              <polygon points="9.545 15.568 15.818 12 9.545 8.432" fill="#FFFFFF" />
            </svg>
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-white">
              YouTube
            </h1>
            <p className="text-sm text-zinc-400">Entertainment, in sync.</p>
          </div>
        </div>

        <div className="mt-8 rounded-3xl border border-white/10 bg-[#141418] p-6 shadow-2xl">
          <h2 className="text-lg font-medium text-white">Connect to TV</h2>
          <p className="mt-1 text-sm text-zinc-400">
            Scan the QR code on your TV screen to start controlling it.
          </p>

          <button
            type="button"
            disabled={busy}
            onClick={() => setScannerOpen(true)}
            className="yuno-press mt-5 flex w-full items-center justify-center gap-2.5 rounded-2xl bg-[#FF0033] px-5 py-3.5 text-base font-medium text-white shadow-lg shadow-[#FF0033]/25 hover:bg-[#FF2A4B] disabled:opacity-50"
          >
            <QrCode className="h-5 w-5" />
            <span>{busy ? 'Connecting…' : 'Scan TV QR Code'}</span>
          </button>

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-white/10" />
            <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              or enter code
            </span>
            <div className="h-px flex-1 bg-white/10" />
          </div>

          <form onSubmit={handleSubmit}>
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
              className="w-full rounded-2xl border border-white/10 bg-[#0A0A0C] px-4 py-3 text-center font-mono text-xl font-semibold tracking-[0.28em] text-white placeholder:text-zinc-600 focus:border-[#FF0033] focus:outline-none"
            />

            {showCustomServer && (
              <input
                type="text"
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
                placeholder="Custom server URL (optional)"
                autoComplete="off"
                className="mt-3 w-full rounded-2xl border border-white/10 bg-[#0A0A0C] px-4 py-2.5 font-mono text-xs text-white placeholder:text-zinc-600 focus:border-[#FF0033] focus:outline-none"
              />
            )}

            {error && (
              <div className="mt-3 rounded-xl border border-[#FF0033]/35 bg-[#FF0033]/10 px-3.5 py-2.5 text-sm text-red-200">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy || code.trim().length < 4}
              className="yuno-press mt-4 flex w-full items-center justify-center gap-2 rounded-2xl border border-white/10 bg-[#1E1E24] px-5 py-3 text-sm font-medium text-white hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <span>Connect</span>
              <ArrowRight className="h-4 w-4" />
            </button>

            <div className="mt-3 text-center">
              <button
                type="button"
                onClick={() => setShowCustomServer((v) => !v)}
                className="text-[11px] text-zinc-500 hover:text-zinc-300"
              >
                {showCustomServer ? 'Hide custom server' : 'Custom server'}
              </button>
            </div>
          </form>
        </div>

        {!pwa.isInstalled && (
          <div className="mt-4">
            {pwa.canPrompt ? (
              <button
                type="button"
                onClick={() => void pwa.promptInstall()}
                className="yuno-press flex w-full items-center justify-center gap-2 rounded-2xl border border-white/10 bg-[#141418] px-4 py-3 text-xs font-medium text-zinc-200 hover:border-white/20"
              >
                <Download className="h-4 w-4 text-[#FF0033]" />
                <span>Install App on Home Screen</span>
              </button>
            ) : pwa.isIos ? (
              <div className="rounded-2xl border border-white/10 bg-[#141418] px-4 py-2.5 text-center text-xs text-zinc-400">
                Tap <strong className="text-zinc-200">Share</strong> →{' '}
                <strong className="text-zinc-200">Add to Home Screen</strong> to install as an app.
              </div>
            ) : (
              <div className="rounded-2xl border border-white/10 bg-[#141418] px-4 py-2.5 text-center text-xs text-zinc-400">
                Open browser menu (<strong className="text-zinc-200">⋮</strong>) →{' '}
                <strong className="text-zinc-200">Install app / Add to Home screen</strong>.
              </div>
            )}
          </div>
        )}

        <p className="mt-6 text-center text-xs text-zinc-500">
          Made with care by Hanova.
        </p>
      </div>

      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={({ code: scannedCode, serverUrl: scannedServer }) => {
          setScannerOpen(false);
          setCode(scannedCode);
          if (scannedServer) setServerUrl(scannedServer);
          void onPair(scannedCode, undefined, scannedServer);
        }}
      />
    </div>
  );
}
