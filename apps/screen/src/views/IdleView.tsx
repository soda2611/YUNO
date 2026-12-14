import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Gamepad2,
  Music2,
  Play,
  QrCode,
  Smartphone,
  Tv,
  X,
} from 'lucide-react';
import type { SessionState, VideoTrack } from '@yuno/protocol';
import { loadCachedScreenLibrary } from '../store/localStorage';

interface IdleViewProps {
  session: SessionState | null;
  coreConnected: boolean;
  lastDpad?: { key: 'up' | 'down' | 'left' | 'right' | 'enter' | 'back'; seq: number } | null;
  onOpenApp?: (appId: 'youtube' | 'ytmusic' | 'games') => void;
  onPlayTrack?: (track: VideoTrack) => void;
  onFetchQrSvg: () => Promise<string>;
  onRotateCode: () => Promise<void>;
  onRefreshPairing: () => Promise<void>;
}

const AMBIENT_WALLPAPERS: Array<{
  type: 'video' | 'image';
  url: string;
  poster?: string;
  caption: string;
}> = [
  {
    type: 'video',
    url: 'https://assets.mixkit.co/videos/44915/44915-720.mp4',
    poster:
      'https://images.unsplash.com/photo-1528127269322-539801943592?auto=format&fit=crop&w=1920&q=80',
    caption: 'Vịnh Hạ Long · Quảng Ninh',
  },
  {
    type: 'image',
    url: 'https://images.unsplash.com/photo-1609412058473-c199497c3c5d?auto=format&fit=crop&w=1920&q=80',
    caption: 'Mù Cang Chải · Yên Bái',
  },
  {
    type: 'video',
    url: 'https://assets.mixkit.co/videos/20198/20198-720.mp4',
    poster:
      'https://images.unsplash.com/photo-1528127269322-539801943592?auto=format&fit=crop&w=1920&q=80',
    caption: 'Hoàng hôn Vịnh Hạ Long · Quảng Ninh',
  },
  {
    type: 'image',
    url: 'https://images.unsplash.com/photo-1596401057633-54a8fe8ef647?auto=format&fit=crop&w=1920&q=80',
    caption: 'Phố cổ Hội An · Quảng Nam',
  },
  {
    type: 'video',
    url: 'https://assets.mixkit.co/videos/26137/26137-720.mp4',
    poster:
      'https://images.unsplash.com/photo-1504457047772-27faf1c00561?auto=format&fit=crop&w=1920&q=80',
    caption: 'Tràng An · Ninh Bình',
  },
  {
    type: 'image',
    url: 'https://images.unsplash.com/photo-1705253920175-8df4e2408113?auto=format&fit=crop&w=1920&q=80',
    caption: 'Thành phố Hồ Chí Minh',
  },
];

function formatClock(now: Date): string {
  return now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatDateLabel(now: Date): string {
  return now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

export function IdleView({
  session,
  coreConnected,
  lastDpad,
  onOpenApp,
  onPlayTrack,
  onFetchQrSvg,
  onRotateCode,
  onRefreshPairing,
}: IdleViewProps) {
  const [qrSvg, setQrSvg] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [clock, setClock] = useState<string>(() => formatClock(new Date()));
  const [dateLabel, setDateLabel] = useState<string>(() => formatDateLabel(new Date()));
  const [wallIdx, setWallIdx] = useState<number>(0);
  const [qrOpen, setQrOpen] = useState(false);
  const [focusIndex, setFocusIndex] = useState(0);
  const [rotating, setRotating] = useState(false);
  const [recentTracks, setRecentTracks] = useState<VideoTrack[]>(() =>
    loadCachedScreenLibrary().history.slice(0, 4),
  );

  const pairing = session?.pairing;
  const pairTargetUrl = pairing
    ? `${pairing.lanUrl}/?pair=${encodeURIComponent(pairing.code)}`
    : '';

  useEffect(() => {
    const id = window.setInterval(() => {
      const now = new Date();
      setClock(formatClock(now));
      setDateLabel(formatDateLabel(now));
      setRecentTracks(loadCachedScreenLibrary().history.slice(0, 4));
      if (pairing?.expiresAtMs && Date.now() >= pairing.expiresAtMs) {
        void onRefreshPairing();
      }
    }, 15_000);
    return () => {
      window.clearInterval(id);
    };
  }, [pairing?.expiresAtMs, onRefreshPairing]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setWallIdx((prev) => (prev + 1) % AMBIENT_WALLPAPERS.length);
    }, 10_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!pairing?.code) return;
    let cancelled = false;
    void onFetchQrSvg().then((svg) => {
      if (!cancelled && svg) {
        setQrSvg(svg);
      }
    });
    if (pairTargetUrl) {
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
    }
    return () => {
      cancelled = true;
    };
  }, [pairing?.code, pairTargetUrl, onFetchQrSvg]);

  const handleRotate = async () => {
    if (rotating) return;
    setRotating(true);
    try {
      await onRotateCode();
    } finally {
      setRotating(false);
    }
  };

  const apps = useMemo(
    () => [
      {
        id: 'youtube' as const,
        name: 'YouTube',
        subtitle: 'Watch videos & live streams',
        accent: 'from-[#FF0033]/25 to-[#FF0033]/5 border-[#FF0033]/35',
        icon: (
          <svg viewBox="0 0 24 24" className="h-7 w-7" aria-hidden="true">
            <path
              fill="#FF0033"
              d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814z"
            />
            <polygon points="9.545 15.568 15.818 12 9.545 8.432" fill="#FFFFFF" />
          </svg>
        ),
      },
      {
        id: 'ytmusic' as const,
        name: 'YT Music',
        subtitle: 'Music & playlists on TV',
        accent: 'from-rose-500/20 to-rose-500/5 border-rose-500/30',
        icon: (
          <svg viewBox="0 0 24 24" className="h-7 w-7" aria-hidden="true">
            <circle cx="12" cy="12" r="11" fill="#FF0033" />
            <circle
              cx="12"
              cy="12"
              r="6.8"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="1.2"
            />
            <polygon points="10,8.8 16,12 10,15.2" fill="#FFFFFF" />
          </svg>
        ),
      },
      {
        id: 'games' as const,
        name: 'Arcade',
        subtitle: 'Play with phone D-Pad',
        accent: 'from-emerald-500/20 to-emerald-500/5 border-emerald-500/30',
        icon: <Gamepad2 className="h-7 w-7 text-emerald-400" />,
      },
    ],
    [],
  );

  const totalItems = apps.length + recentTracks.length;
  const focusIndexRef = useRef(focusIndex);
  focusIndexRef.current = focusIndex;
  const lastHandledSeqRef = useRef<number>(0);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const videoRefs = useRef<Array<HTMLVideoElement | null>>([]);

  const activateFocused = useCallback(
    (idx: number) => {
      if (idx < apps.length) {
        onOpenApp?.(apps[idx].id);
      } else {
        const track = recentTracks[idx - apps.length];
        if (track) onPlayTrack?.(track);
      }
    },
    [apps, recentTracks, onOpenApp, onPlayTrack],
  );
  const activateFocusedRef = useRef(activateFocused);
  activateFocusedRef.current = activateFocused;

  const moveFocus = useCallback(
    (key: 'up' | 'down' | 'left' | 'right') => {
      setFocusIndex((prev) => {
        if (totalItems <= 1) return 0;
        const curEl = itemRefs.current[prev];
        if (!curEl) return 0;
        const curRect = curEl.getBoundingClientRect();
        const curCx = curRect.left + curRect.width / 2;
        const curCy = curRect.top + curRect.height / 2;

        const boxes: Array<{
          idx: number;
          cx: number;
          cy: number;
          dx: number;
          dy: number;
        }> = [];
        for (let i = 0; i < totalItems; i += 1) {
          const el = itemRefs.current[i];
          if (!el) continue;
          const r = el.getBoundingClientRect();
          const cx = r.left + r.width / 2;
          const cy = r.top + r.height / 2;
          boxes.push({ idx: i, cx, cy, dx: cx - curCx, dy: cy - curCy });
        }

        let bestIdx = -1;
        let bestScore = Infinity;

        for (const b of boxes) {
          if (b.idx === prev) continue;
          if (key === 'up' && b.dy >= -10) continue;
          if (key === 'down' && b.dy <= 10) continue;
          if (key === 'left' && (b.dx >= -10 || Math.abs(b.dy) > curRect.height * 0.7)) continue;
          if (key === 'right' && (b.dx <= 10 || Math.abs(b.dy) > curRect.height * 0.7)) continue;

          const score =
            key === 'up' || key === 'down'
              ? Math.abs(b.dy) * 2 + Math.abs(b.dx)
              : Math.abs(b.dx) * 2 + Math.abs(b.dy);
          if (score < bestScore) {
            bestScore = score;
            bestIdx = b.idx;
          }
        }

        // Wrap-around across rows / columns when reaching an edge
        if (bestIdx === -1 && boxes.length > 0) {
          if (key === 'right') {
            const below = boxes.filter((b) => b.dy > curRect.height * 0.5);
            if (below.length > 0) {
              const minCy = Math.min(...below.map((b) => b.cy));
              const nextRow = below.filter((b) => Math.abs(b.cy - minCy) < 20);
              nextRow.sort((a, b) => a.cx - b.cx);
              bestIdx = nextRow[0]?.idx ?? -1;
            } else {
              const minCy = Math.min(...boxes.map((b) => b.cy));
              const firstRow = boxes.filter((b) => Math.abs(b.cy - minCy) < 20);
              firstRow.sort((a, b) => a.cx - b.cx);
              bestIdx = firstRow[0]?.idx ?? -1;
            }
          } else if (key === 'left') {
            const above = boxes.filter((b) => b.dy < -curRect.height * 0.5);
            if (above.length > 0) {
              const maxCy = Math.max(...above.map((b) => b.cy));
              const prevRow = above.filter((b) => Math.abs(b.cy - maxCy) < 20);
              prevRow.sort((a, b) => b.cx - a.cx);
              bestIdx = prevRow[0]?.idx ?? -1;
            } else {
              const maxCy = Math.max(...boxes.map((b) => b.cy));
              const lastRow = boxes.filter((b) => Math.abs(b.cy - maxCy) < 20);
              lastRow.sort((a, b) => b.cx - a.cx);
              bestIdx = lastRow[0]?.idx ?? -1;
            }
          } else if (key === 'down') {
            const minCy = Math.min(...boxes.map((b) => b.cy));
            const firstRow = boxes.filter((b) => Math.abs(b.cy - minCy) < 20);
            firstRow.sort((a, b) => Math.abs(a.cx - curCx) - Math.abs(b.cx - curCx));
            bestIdx = firstRow[0]?.idx ?? -1;
          } else if (key === 'up') {
            const maxCy = Math.max(...boxes.map((b) => b.cy));
            const lastRow = boxes.filter((b) => Math.abs(b.cy - maxCy) < 20);
            lastRow.sort((a, b) => Math.abs(a.cx - curCx) - Math.abs(b.cx - curCx));
            bestIdx = lastRow[0]?.idx ?? -1;
          }
        }

        if (bestIdx !== -1) {
          itemRefs.current[bestIdx]?.scrollIntoView({
            block: 'nearest',
            behavior: 'smooth',
          });
          return bestIdx;
        }
        return prev;
      });
    },
    [totalItems],
  );
  const moveFocusRef = useRef(moveFocus);
  moveFocusRef.current = moveFocus;

  useEffect(() => {
    if (!lastDpad || lastDpad.seq === lastHandledSeqRef.current) return;
    lastHandledSeqRef.current = lastDpad.seq;

    if (
      lastDpad.key === 'up' ||
      lastDpad.key === 'down' ||
      lastDpad.key === 'left' ||
      lastDpad.key === 'right'
    ) {
      moveFocusRef.current(lastDpad.key);
    } else if (lastDpad.key === 'enter') {
      activateFocusedRef.current(focusIndexRef.current);
    } else if (lastDpad.key === 'back') {
      setQrOpen(false);
    }
  }, [lastDpad]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        moveFocus('right');
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        moveFocus('left');
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        moveFocus('down');
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        moveFocus('up');
      } else if (e.key === 'Enter') {
        e.preventDefault();
        activateFocused(focusIndex);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [moveFocus, focusIndex, activateFocused]);

  const onlinePhones =
    session?.connectedDevices.filter((d) => d.connected).length ?? 0;

  const formattedCode = pairing?.code
    ? `${pairing.code.slice(0, 3)} ${pairing.code.slice(3)}`
    : '--- ---';

  const showSideQr = onlinePhones === 0;

  const focusedTrack =
    focusIndex >= apps.length ? recentTracks[focusIndex - apps.length] : null;
  const focusedApp = focusIndex < apps.length ? apps[focusIndex] : apps[0];
  const currentWall = AMBIENT_WALLPAPERS[wallIdx];

  useEffect(() => {
    const timers: number[] = [];
    AMBIENT_WALLPAPERS.forEach((w, idx) => {
      if (w.type !== 'video') return;
      const vid = videoRefs.current[idx];
      if (!vid) return;
      if (!focusedTrack && idx === wallIdx) {
        try {
          vid.currentTime = 0;
        } catch {
          // ignore if metadata not yet loaded
        }
        void vid.play().catch(() => {});
      } else {
        const t = window.setTimeout(() => {
          vid.pause();
        }, 1850);
        timers.push(t);
      }
    });
    return () => {
      for (const t of timers) window.clearTimeout(t);
    };
  }, [wallIdx, focusedTrack]);

  return (
    <div className="yuno-tv-enter relative flex h-full w-full flex-col justify-between overflow-hidden bg-[#070709] px-10 py-8 lg:px-16 lg:py-10">
      {/* Dynamic Ambient Wallpaper / Video / Focused Video Backdrop */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {AMBIENT_WALLPAPERS.map((w, idx) =>
          w.type === 'video' ? (
            <video
              key={w.url}
              ref={(el) => {
                videoRefs.current[idx] = el;
              }}
              src={w.url}
              poster={w.poster}
              autoPlay
              muted
              loop
              playsInline
              className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-[1800ms] ease-out ${
                !focusedTrack && idx === wallIdx ? 'opacity-70' : 'opacity-0'
              }`}
            />
          ) : (
            <img
              key={w.url}
              src={w.url}
              alt=""
              className={`absolute inset-0 h-full w-full object-cover transition-all duration-[1800ms] ease-out ${
                !focusedTrack && idx === wallIdx
                  ? 'scale-105 opacity-65'
                  : 'scale-100 opacity-0'
              }`}
            />
          ),
        )}
        {focusedTrack?.thumbnailUrl && (
          <img
            src={focusedTrack.thumbnailUrl}
            alt=""
            className="absolute inset-0 h-full w-full scale-105 object-cover opacity-50 blur-[2px] transition-opacity duration-700"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#070709] via-[#070709]/55 to-[#070709]/25" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#070709]/75 via-[#070709]/25 to-transparent" />
      </div>

      {/* Top OS Bar */}
      <header className="relative z-20 flex items-center justify-between">
        <div className="flex items-center gap-3.5 rounded-full border border-white/10 bg-black/40 px-4 py-2 backdrop-blur-xl">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#FF0033] text-white shadow-lg shadow-[#FF0033]/30">
            <Tv className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight text-white">
              {session?.deviceName ?? 'YUNO TV OS'}
            </div>
            <div className="text-[11px] text-zinc-300">
              {coreConnected
                ? onlinePhones > 0
                  ? 'Phone connected'
                  : 'Ready to connect'
                : 'Connecting…'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {pairing && !showSideQr && (
            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="flex items-center gap-2 rounded-full border border-white/15 bg-black/45 px-4 py-2 text-xs font-medium text-zinc-100 backdrop-blur-xl transition hover:border-white/35 hover:bg-black/65"
            >
              <QrCode className="h-3.5 w-3.5 text-[#FF0033]" />
              <span className="font-mono tracking-wider">{formattedCode}</span>
            </button>
          )}
          {pairing && showSideQr && (
            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="flex items-center gap-2 rounded-full border border-white/15 bg-black/45 px-4 py-2 text-xs font-medium text-zinc-100 backdrop-blur-xl transition hover:border-white/35 hover:bg-black/65 lg:hidden"
            >
              <QrCode className="h-3.5 w-3.5 text-[#FF0033]" />
              <span className="font-mono tracking-wider">{formattedCode}</span>
            </button>
          )}
          <div className="pointer-events-none flex items-baseline gap-2.5 rounded-full border border-white/10 bg-black/40 px-4 py-1.5 backdrop-blur-xl">
            <span className="text-xs font-medium text-zinc-400">{dateLabel}</span>
            <span className="font-mono text-xl font-semibold tracking-tight text-white tabular-nums">
              {clock}
            </span>
          </div>
        </div>
      </header>

      {/* Main TV OS Content */}
      <div className="relative z-10 flex flex-1 items-end justify-between gap-10 pb-4 pt-6">
        <div className="flex min-w-0 flex-1 flex-col gap-6">
          {/* App Launcher Row */}
          <div>
            <div className="grid grid-cols-3 gap-4 lg:max-w-3xl">
              {apps.map((app, idx) => {
                const focused = focusIndex === idx;
                return (
                  <button
                    key={app.id}
                    ref={(el) => {
                      itemRefs.current[idx] = el;
                    }}
                    type="button"
                    onClick={() => {
                      setFocusIndex(idx);
                      onOpenApp?.(app.id);
                    }}
                    className={`group flex flex-col items-start justify-between rounded-3xl border bg-gradient-to-br p-5 text-left backdrop-blur-xl transition-all duration-200 ${app.accent} ${
                      focused
                        ? 'scale-[1.04] bg-black/55 ring-2 ring-white shadow-2xl'
                        : 'bg-black/40 opacity-85 hover:opacity-100'
                    }`}
                  >
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-black/45 shadow-inner">
                      {app.icon}
                    </div>
                    <div className="mt-4">
                      <div className="text-lg font-semibold text-white">{app.name}</div>
                      <div className="mt-0.5 text-xs text-zinc-200">{app.subtitle}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Continue Watching Row */}
          {recentTracks.length > 0 && (
            <div>
              <div className="mb-3 text-[11px] font-semibold uppercase tracking-[0.22em] text-zinc-300">
                Continue Watching
              </div>
              <div className="grid grid-cols-2 gap-3.5 lg:max-w-4xl lg:grid-cols-4">
                {recentTracks.map((track, i) => {
                  const idx = apps.length + i;
                  const focused = focusIndex === idx;
                  return (
                    <button
                      key={track.videoId}
                      ref={(el) => {
                        itemRefs.current[idx] = el;
                      }}
                      type="button"
                      onClick={() => {
                        setFocusIndex(idx);
                        onPlayTrack?.(track);
                      }}
                      className={`group overflow-hidden rounded-2xl border bg-black/55 text-left backdrop-blur-xl transition-all duration-200 ${
                        focused
                          ? 'scale-[1.04] border-white ring-2 ring-white shadow-2xl'
                          : 'border-white/15 hover:border-white/35'
                      }`}
                    >
                      <div className="relative aspect-video w-full bg-black">
                        <img
                          src={track.thumbnailUrl}
                          alt={track.title}
                          className="h-full w-full object-cover"
                        />
                        <div className="absolute inset-0 flex items-center justify-center bg-black/35 opacity-0 transition group-hover:opacity-100">
                          <Play className="h-8 w-8 fill-white text-white" />
                        </div>
                      </div>
                      <div className="p-2.5">
                        <div className="line-clamp-1 text-xs font-medium text-white">
                          {track.title}
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-zinc-400">
                          {track.channelTitle}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Compact Side QR Card when no phone is connected */}
        {pairing && showSideQr && (
          <div className="hidden shrink-0 flex-col items-center rounded-3xl border border-white/15 bg-black/55 p-6 shadow-2xl backdrop-blur-2xl lg:flex">
            <div className="rounded-2xl bg-white p-2.5 shadow-lg">
              {qrSvg ? (
                <div
                  className="h-44 w-44 [&>svg]:h-full [&>svg]:w-full"
                  dangerouslySetInnerHTML={{ __html: qrSvg }}
                />
              ) : qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="Scan to open Mobile Remote"
                  className="h-44 w-44"
                />
              ) : (
                <div className="h-44 w-44 animate-pulse rounded-xl bg-zinc-200" />
              )}
            </div>
            <div className="mt-4 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.2em] text-zinc-400">
              <Smartphone className="h-3.5 w-3.5 text-[#FF0033]" />
              <span>Scan or enter code</span>
            </div>
            <div className="mt-1.5 font-mono text-3xl font-semibold tracking-[0.22em] text-white tabular-nums">
              {formattedCode}
            </div>
            <button
              type="button"
              onClick={() => void handleRotate()}
              disabled={rotating}
              className="mt-3 rounded-full border border-white/10 bg-[#1B1B21] px-4 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-[#FF0033]/60 hover:text-white disabled:opacity-50"
            >
              {rotating ? 'Refreshing…' : 'Refresh code'}
            </button>
          </div>
        )}
      </div>

      {/* Footer Caption */}
      <footer className="relative z-10 flex items-center justify-end text-xs text-zinc-400">
        <span>{focusedTrack ? focusedTrack.channelTitle : currentWall.caption}</span>
      </footer>

      {/* QR Modal */}
      {qrOpen && pairing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6 backdrop-blur-sm"
          onClick={() => setQrOpen(false)}
        >
          <div
            className="relative flex flex-col items-center rounded-3xl border border-white/10 bg-[#141418] p-8 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setQrOpen(false)}
              className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full bg-[#1E1E24] text-zinc-400 hover:text-white"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="rounded-2xl bg-white p-3">
              {qrSvg ? (
                <div
                  className="h-56 w-56 [&>svg]:h-full [&>svg]:w-full"
                  dangerouslySetInnerHTML={{ __html: qrSvg }}
                />
              ) : (
                qrDataUrl && (
                  <img src={qrDataUrl} alt="Pair QR" className="h-56 w-56" />
                )
              )}
            </div>
            <div className="mt-5 font-mono text-4xl font-semibold tracking-[0.24em] text-white">
              {formattedCode}
            </div>
            <button
              type="button"
              onClick={() => void handleRotate()}
              disabled={rotating}
              className="mt-4 rounded-full border border-white/15 bg-[#1E1E24] px-5 py-2 text-xs font-medium text-zinc-200 transition hover:border-[#FF0033]/60 hover:text-white disabled:opacity-50"
            >
              {rotating ? 'Refreshing…' : 'Refresh code'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
