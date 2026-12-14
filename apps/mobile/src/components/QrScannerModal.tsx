import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, X } from 'lucide-react';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onDetected: (result: { code: string; serverUrl?: string }) => void;
}

function parseTvQrPayload(
  raw: string,
): { code: string; serverUrl?: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^[A-Za-z0-9]{4,8}$/.test(trimmed)) {
    return { code: trimmed.toUpperCase() };
  }

  try {
    const url = new URL(trimmed);
    const pair = url.searchParams.get('pair')?.trim();
    if (!pair || pair.length < 4) return null;
    const serverParam = url.searchParams.get('server')?.trim();
    return {
      code: pair.toUpperCase(),
      serverUrl: serverParam || url.origin,
    };
  } catch {
    return null;
  }
}

export function QrScannerModal({
  open,
  onClose,
  onDetected,
}: QrScannerModalProps) {
  const { mounted, visible } = useAnimatedPresence(open, 230);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [camError, setCamError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setCamError(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setCamError(
        'Camera access is unavailable in this browser context. Use your phone Camera app to scan the TV QR, or enter the code below.',
      );
      return;
    }

    let stopped = false;
    let stream: MediaStream | null = null;
    let rafId = 0;
    let lastScanMs = 0;

    const scanLoop = (now: number) => {
      if (stopped) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;

      if (
        video &&
        canvas &&
        video.readyState >= HTMLMediaElement.HAVE_ENOUGH_DATA &&
        now - lastScanMs >= 120
      ) {
        lastScanMs = now;
        const w = video.videoWidth;
        const h = video.videoHeight;
        if (w > 0 && h > 0) {
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(video, 0, 0, w, h);
            const imgData = ctx.getImageData(0, 0, w, h);
            const hit = jsQR(imgData.data, w, h, {
              inversionAttempts: 'dontInvert',
            });
            if (hit?.data) {
              const parsed = parseTvQrPayload(hit.data);
              if (parsed) {
                stopped = true;
                try {
                  navigator.vibrate?.(45);
                } catch {
                  // ignore
                }
                stream?.getTracks().forEach((t) => t.stop());
                onDetected(parsed);
                return;
              }
            }
          }
        }
      }

      rafId = window.requestAnimationFrame(scanLoop);
    };

    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      })
      .then((mediaStream) => {
        if (stopped) {
          mediaStream.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = mediaStream;
        if (videoRef.current) {
          videoRef.current.srcObject = mediaStream;
          void videoRef.current.play().catch(() => {});
        }
        rafId = window.requestAnimationFrame(scanLoop);
      })
      .catch(() => {
        if (!stopped) {
          setCamError(
            'Could not open camera. Allow camera permission, or scan the TV QR with your phone Camera app.',
          );
        }
      });

    return () => {
      stopped = true;
      window.cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [open, onDetected]);

  if (!mounted) return null;

  return (
    <div
      data-open={visible}
      className="yuno-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        data-open={visible}
        className="yuno-modal w-full max-w-sm overflow-hidden rounded-3xl border border-white/10 bg-[#141418] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Camera className="h-4 w-4 text-[#FF0033]" />
            <span>Scan TV QR Code</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="yuno-press flex h-8 w-8 items-center justify-center rounded-full bg-[#1E1E24] text-zinc-300 hover:text-white"
            aria-label="Close scanner"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="relative mt-4 aspect-square w-full overflow-hidden rounded-2xl bg-[#0A0A0C]">
          {camError ? (
            <div className="flex h-full items-center justify-center p-6 text-center text-xs leading-relaxed text-zinc-400">
              {camError}
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                playsInline
                muted
                className="h-full w-full object-cover"
              />
              <div className="pointer-events-none absolute inset-8 rounded-2xl border-2 border-[#FF0033]/75 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
            </>
          )}
          <canvas ref={canvasRef} className="hidden" />
        </div>

        <p className="mt-3 text-center text-xs text-zinc-400">
          Point your camera at the QR code shown on the TV screen.
        </p>
      </div>
    </div>
  );
}
