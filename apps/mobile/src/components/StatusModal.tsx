import { Download, Tv, Unplug, X } from 'lucide-react';
import type { SessionState } from '@yuno/protocol';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import { usePwaInstall } from '../hooks/usePwaInstall';

interface StatusModalProps {
  open: boolean;
  onClose: () => void;
  session: SessionState | null;
  wsConnected: boolean;
  onUnpair: () => void;
}

export function StatusModal({
  open,
  onClose,
  session,
  wsConnected,
  onUnpair,
}: StatusModalProps) {
  const { mounted, visible } = useAnimatedPresence(open, 230);
  const pwa = usePwaInstall();
  if (!mounted) return null;

  const statusText = !wsConnected
    ? 'Reconnecting…'
    : session?.screenConnected
      ? 'Connected'
      : 'TV Offline';

  const statusClass = !wsConnected
    ? 'text-amber-400'
    : session?.screenConnected
      ? 'text-emerald-400'
      : 'text-[#FF2A4B]';

  return (
    <div
      data-open={visible}
      className="yuno-backdrop fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 backdrop-blur-sm sm:items-center"
      onClick={onClose}
    >
      <div
        data-open={visible}
        className="yuno-modal w-full max-w-md rounded-3xl border border-white/10 bg-[#141418] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-white">
              {session?.deviceName ?? 'YUNO TV OS'}
            </h2>
            <p className="text-xs text-zinc-400">YUNO Remote</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="yuno-press flex h-9 w-9 items-center justify-center rounded-full bg-[#1E1E24] text-zinc-300 hover:text-white"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-2.5">
          <div className="flex items-center justify-between rounded-2xl border border-white/5 bg-[#0A0A0C] px-4 py-3">
            <div className="flex items-center gap-3">
              <Tv className="h-4 w-4 text-zinc-400" />
              <span className="text-sm text-zinc-200">Connection</span>
            </div>
            <span className={`text-xs font-medium ${statusClass}`}>
              {statusText}
            </span>
          </div>

          {session?.pairing?.code && (
            <div className="flex items-center justify-between rounded-2xl border border-white/5 bg-[#0A0A0C] px-4 py-3">
              <span className="text-sm text-zinc-400">Pair Code</span>
              <span className="font-mono text-sm font-semibold tracking-widest text-white">
                {session.pairing.code}
              </span>
            </div>
          )}
        </div>

        {!pwa.isInstalled && (
          <div className="mt-4">
            {pwa.canPrompt ? (
              <button
                type="button"
                onClick={() => void pwa.promptInstall()}
                className="yuno-press flex w-full items-center justify-center gap-2 rounded-2xl border border-white/10 bg-[#1E1E24] px-4 py-3 text-sm font-medium text-white hover:bg-white/10"
              >
                <Download className="h-4 w-4 text-[#FF0033]" />
                <span>Install as App</span>
              </button>
            ) : pwa.isIos ? (
              <div className="rounded-2xl border border-white/10 bg-[#0A0A0C] px-4 py-3 text-center text-xs text-zinc-400">
                Tap <strong className="text-zinc-200">Share</strong> →{' '}
                <strong className="text-zinc-200">Add to Home Screen</strong> to install.
              </div>
            ) : (
              <div className="rounded-2xl border border-white/10 bg-[#0A0A0C] px-4 py-3 text-center text-xs text-zinc-400">
                Open browser menu (<strong className="text-zinc-200">⋮</strong>) →{' '}
                <strong className="text-zinc-200">Add to Home screen</strong>.
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            onClose();
            onUnpair();
          }}
          className="yuno-press mt-3 flex w-full items-center justify-center gap-2 rounded-2xl border border-[#FF0033]/30 bg-[#FF0033]/10 px-4 py-3 text-sm font-medium text-red-200 hover:bg-[#FF0033]/20"
        >
          <Unplug className="h-4 w-4" />
          <span>Switch TV</span>
        </button>

        <div className="mt-6 border-t border-white/5 pt-4 text-center">
          <div className="text-xs font-medium text-zinc-300">
            Entertainment, in sync.
          </div>
          <div className="mt-0.5 text-xs text-zinc-500">
            Made with care by Hanova.
          </div>
        </div>
      </div>
    </div>
  );
}
