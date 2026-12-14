import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Maximize2, Minimize2, Smartphone, Wifi } from 'lucide-react';
import type { SessionState } from '@yuno/protocol';

interface IdleViewProps {
  session: SessionState | null;
  coreConnected: boolean;
}

function formatClock(now: Date): string {
  return now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function IdleView({ session, coreConnected }: IdleViewProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [clock, setClock] = useState<string>(() => formatClock(new Date()));
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() =>
    Boolean(document.fullscreenElement),
  );

  useEffect(() => {
    const id = window.setInterval(() => {
      setClock(formatClock(new Date()));
    }, 15_000);
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, []);

  const toggleFullscreen = () => {
    try {
      if (document.fullscreenElement) {
        void document.exitFullscreen();
      } else {
        void document.documentElement.requestFullscreen();
      }
    } catch {
      // ignore if browser blocks fullscreen
    }
  };

  const pairing = session?.pairing;
  const pairTargetUrl = pairing
    ? `${pairing.lanUrl}/?pair=${encodeURIComponent(pairing.code)}`
    : '';

  useEffect(() => {
    if (!pairTargetUrl) return;
    let cancelled = false;
    QRCode.toDataURL(pairTargetUrl, {
      width: 340,
      margin: 2,
      color: {
        dark: '#0A0A0C',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [pairTargetUrl]);

  const onlinePhones =
    session?.connectedDevices.filter((d) => d.connected).length ?? 0;

  const formattedCode = pairing?.code
    ? `${pairing.code.slice(0, 3)} ${pairing.code.slice(3)}`
    : '--- ---';

  return (
    <div className="yuno-tv-enter relative flex h-full w-full items-center justify-between overflow-hidden bg-[#0A0A0C] px-16 py-12 lg:px-24">
      {/* Subtle cinema red ambient glow */}
      <div
        className="pointer-events-none absolute -left-44 -top-44 h-[580px] w-[580px] rounded-full opacity-20 blur-[150px]"
        style={{ background: 'radial-gradient(circle, #FF0033 0%, transparent 70%)' }}
      />
      <div
        className="pointer-events-none absolute -bottom-56 right-12 h-[420px] w-[420px] rounded-full opacity-10 blur-[140px]"
        style={{ background: 'radial-gradient(circle, #FF0033 0%, transparent 70%)' }}
      />

      {/* Top-right 10-foot local clock + Fullscreen toggle */}
      <div className="absolute right-14 top-10 z-20 flex items-center gap-4 lg:right-24">
        <button
          type="button"
          onClick={toggleFullscreen}
          className="flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-[#141418] text-zinc-400 transition hover:border-white/25 hover:text-white"
          title={isFullscreen ? 'Exit fullscreen (F)' : 'Enter fullscreen (F)'}
          aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
        >
          {isFullscreen ? (
            <Minimize2 className="h-4 w-4" />
          ) : (
            <Maximize2 className="h-4 w-4" />
          )}
        </button>
        <div className="pointer-events-none font-mono text-2xl font-medium tracking-tight text-zinc-400 tabular-nums">
          {clock}
        </div>
      </div>

      {/* Left: Brand & Status */}
      <div className="relative z-10 flex max-w-xl flex-col justify-between gap-12">
        <div>
          <div className="text-sm font-medium uppercase tracking-[0.25em] text-zinc-400">
            {session?.deviceName ?? 'YouTube TV'}
          </div>

          <h1 className="mt-5 flex items-center gap-4 text-6xl font-semibold tracking-tight text-white lg:text-7xl">
            <svg viewBox="0 0 24 24" className="h-14 w-16 shrink-0 lg:h-16 lg:w-20" aria-hidden="true">
              <path
                fill="#FF0033"
                d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814z"
              />
              <polygon points="9.545 15.568 15.818 12 9.545 8.432" fill="#FFFFFF" />
            </svg>
            <span>YouTube</span>
          </h1>
          <p className="mt-3 text-2xl font-normal text-zinc-300 lg:text-3xl">
            Entertainment, in sync.
          </p>
        </div>

        <div className="flex flex-col gap-3">
          <div className="inline-flex w-fit items-center rounded-full border border-white/10 bg-[#141418] px-5 py-2.5 text-base text-zinc-200">
            {coreConnected ? (
              <span>
                {onlinePhones > 0
                  ? `${onlinePhones} controller${onlinePhones > 1 ? 's' : ''} connected — pick a video on your phone`
                  : 'Ready to play — scan with your phone camera'}
              </span>
            ) : (
              <span className="text-amber-300">Connecting to TV…</span>
            )}
          </div>
        </div>
      </div>

      {/* Right: Pairing Card */}
      {pairing && (
        <div className="relative z-10 flex flex-col items-center rounded-3xl border border-white/10 bg-[#141418] p-8 shadow-2xl">
          <div className="rounded-2xl bg-white p-3 shadow-lg">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt="Scan to open YUNO Mobile"
                className="h-52 w-52 lg:h-60 lg:w-60"
              />
            ) : (
              <div className="h-52 w-52 animate-pulse rounded-xl bg-zinc-200 lg:h-60 lg:w-60" />
            )}
          </div>

          <div className="mt-6 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.22em] text-zinc-400">
            <Smartphone className="h-4 w-4 text-[#FF0033]" />
            <span>Scan or enter code</span>
          </div>

          <div className="mt-2 font-mono text-4xl font-semibold tracking-[0.24em] text-white tabular-nums lg:text-5xl">
            {formattedCode}
          </div>

          <div className="mt-4 flex items-center gap-2 rounded-full border border-white/5 bg-[#1E1E24] px-4 py-1.5 text-sm text-zinc-300">
            <Wifi className="h-4 w-4 text-zinc-400" />
            <span className="font-mono">{pairing.lanUrl.replace('http://', '')}</span>
          </div>
        </div>
      )}
    </div>
  );
}
