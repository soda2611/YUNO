import { Monitor, Plus, Smartphone, Trash2, Tv, Unplug, X } from 'lucide-react';
import type { SessionState } from '@yuno/protocol';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import type { SavedTvProfile } from '../store/useYunoSession';

interface StatusModalProps {
  open: boolean;
  onClose: () => void;
  session: SessionState | null;
  wsConnected: boolean;
  savedTvs: SavedTvProfile[];
  activeTvId: string | null;
  onSwitchTv: (tvId: string) => void;
  onRemoveTv: (tvId: string) => void;
  onAddTv: () => void;
  onUnpair: () => void;
}

export function StatusModal({
  open,
  onClose,
  session,
  wsConnected,
  savedTvs,
  activeTvId,
  onSwitchTv,
  onRemoveTv,
  onAddTv,
  onUnpair,
}: StatusModalProps) {
  const { mounted, visible } = useAnimatedPresence(open, 230);
  if (!mounted) return null;

  const onlineDevices =
    session?.connectedDevices.filter((d) => d.connected) ?? [];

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
              {session?.deviceName ?? 'YouTube TV'}
            </h2>
            <p className="text-xs text-zinc-400">YouTube TV Experience</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[#1E1E24] text-zinc-300 hover:text-white"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-2.5">
          <div className="flex items-center justify-between rounded-2xl border border-white/5 bg-[#0A0A0C] px-4 py-3">
            <div className="flex items-center gap-3">
              <Smartphone className="h-4 w-4 text-zinc-400" />
              <span className="text-sm text-zinc-200">Phone → TV Core</span>
            </div>
            <span
              className={`text-xs font-medium ${
                wsConnected ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {wsConnected ? 'Connected' : 'Reconnecting'}
            </span>
          </div>

          <div className="flex items-center justify-between rounded-2xl border border-white/5 bg-[#0A0A0C] px-4 py-3">
            <div className="flex items-center gap-3">
              <Monitor className="h-4 w-4 text-zinc-400" />
              <span className="text-sm text-zinc-200">TV Display</span>
            </div>
            <span
              className={`text-xs font-medium ${
                session?.screenConnected ? 'text-emerald-400' : 'text-[#FF2A4B]'
              }`}
            >
              {session?.screenConnected ? 'Ready' : 'Offline'}
            </span>
          </div>

          {session?.pairing && (
            <div className="flex items-center justify-between rounded-2xl border border-white/5 bg-[#0A0A0C] px-4 py-3">
              <span className="text-sm text-zinc-400">Pair Code</span>
              <span className="font-mono text-sm font-semibold tracking-widest text-white">
                {session.pairing.code}
              </span>
            </div>
          )}

          <div className="flex items-center justify-between rounded-2xl border border-white/5 bg-[#0A0A0C] px-4 py-3">
            <span className="text-sm text-zinc-400">Account</span>
            <span className="text-sm font-medium text-white">
              YouTube Guest (Local)
            </span>
          </div>

          <div className="flex items-center justify-between rounded-2xl border border-white/5 bg-[#0A0A0C] px-4 py-3">
            <span className="text-sm text-zinc-400">Active Controllers</span>
            <span className="text-sm font-medium text-white">
              {onlineDevices.length}
            </span>
          </div>
        </div>

        {savedTvs.length > 0 && (
          <div className="mt-5">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                Switch TV
              </span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onAddTv();
                }}
                className="yuno-press flex items-center gap-1 rounded-full bg-[#1E1E24] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#FF0033]"
              >
                <Plus className="h-3 w-3" />
                <span>Add TV</span>
              </button>
            </div>
            <div className="flex max-h-36 flex-col gap-1.5 overflow-y-auto">
              {savedTvs.map((tv) => {
                const isActive = tv.id === activeTvId;
                return (
                  <div
                    key={tv.id}
                    className={`flex items-center justify-between rounded-2xl border px-3 py-2 ${
                      isActive
                        ? 'border-[#FF0033]/40 bg-[#1B1216]'
                        : 'border-white/5 bg-[#0A0A0C]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (!isActive) onSwitchTv(tv.id);
                        onClose();
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    >
                      <Tv
                        className={`h-4 w-4 shrink-0 ${
                          isActive ? 'text-[#FF0033]' : 'text-zinc-400'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-white">
                          {tv.name}
                        </div>
                        <div className="truncate font-mono text-[10px] text-zinc-500">
                          {tv.serverUrl
                            ? tv.serverUrl.replace(/^https?:\/\//, '')
                            : 'Current Host'}
                        </div>
                      </div>
                    </button>
                    {!isActive && (
                      <button
                        type="button"
                        onClick={() => onRemoveTv(tv.id)}
                        className="yuno-press ml-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-zinc-500 hover:bg-white/5 hover:text-[#FF2A4B]"
                        aria-label="Remove saved TV"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            onClose();
            onUnpair();
          }}
          className="yuno-press mt-5 flex w-full items-center justify-center gap-2 rounded-2xl border border-[#FF0033]/30 bg-[#FF0033]/10 px-4 py-3 text-sm font-medium text-red-200 hover:bg-[#FF0033]/20"
        >
          <Unplug className="h-4 w-4" />
          <span>Disconnect from TV</span>
        </button>

        <div className="mt-5 border-t border-white/5 pt-4 text-center">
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
