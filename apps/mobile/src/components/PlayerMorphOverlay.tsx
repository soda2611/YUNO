import { useEffect, useState } from 'react';
import type { VideoTrack } from '@yuno/protocol';
import { TrackThumbnail } from './TrackThumbnail';

export interface MorphRect {
  top: number;
  left: number;
  width: number;
  height: number;
  borderRadius: number;
}

export interface PlayerMorphState {
  track: VideoTrack;
  artFrom: MorphRect;
  artTo: MorphRect;
  cardFrom?: MorphRect;
  cardTo?: MorphRect;
  direction: 'expand' | 'collapse';
}

interface PlayerMorphOverlayProps {
  morph: PlayerMorphState | null;
  durationMs?: number;
}

export function PlayerMorphOverlay({
  morph,
  durationMs = 340,
}: PlayerMorphOverlayProps) {
  const [active, setActive] = useState(false);

  useEffect(() => {
    if (!morph) {
      setActive(false);
      return;
    }
    setActive(false);
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setActive(true);
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [morph]);

  if (!morph) return null;

  const artRect = active ? morph.artTo : morph.artFrom;
  const cardRect =
    morph.cardFrom && morph.cardTo
      ? active
        ? morph.cardTo
        : morph.cardFrom
      : null;

  const timing = `${durationMs}ms cubic-bezier(0.32, 0.72, 0, 1)`;

  return (
    <div className="pointer-events-none fixed inset-0 z-50">
      {cardRect && (
        <div
          className="border border-white/10 shadow-2xl will-change-[top,left,width,height,border-radius,background-color,opacity]"
          style={{
            position: 'fixed',
            top: cardRect.top,
            left: cardRect.left,
            width: cardRect.width,
            height: cardRect.height,
            borderRadius: cardRect.borderRadius,
            backgroundColor:
              morph.direction === 'expand'
                ? active
                  ? '#0A0A0C'
                  : '#141418'
                : active
                  ? '#141418'
                  : '#0A0A0C',
            opacity: morph.direction === 'collapse' && active ? 0.92 : 1,
            transition: `top ${timing}, left ${timing}, width ${timing}, height ${timing}, border-radius ${timing}, background-color ${timing}, opacity ${timing}`,
          }}
        />
      )}

      <div
        className="overflow-hidden border border-white/10 bg-[#141418] shadow-2xl will-change-[top,left,width,height,border-radius]"
        style={{
          position: 'fixed',
          top: artRect.top,
          left: artRect.left,
          width: artRect.width,
          height: artRect.height,
          borderRadius: artRect.borderRadius,
          transition: `top ${timing}, left ${timing}, width ${timing}, height ${timing}, border-radius ${timing}`,
        }}
      >
        <TrackThumbnail
          track={morph.track}
          className="h-full w-full"
          showDuration={false}
        />
      </div>
    </div>
  );
}

export function measureMorphRect(
  el: HTMLElement | null,
  borderRadius: number,
): MorphRect | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;
  return {
    top: r.top,
    left: r.left,
    width: r.width,
    height: r.height,
    borderRadius,
  };
}
