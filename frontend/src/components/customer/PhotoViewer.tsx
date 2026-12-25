'use client';

import { useCallback, useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { optimizedImg, fallBackToOriginal } from '@/lib/imageUrl';
import { useSheetHabits } from '@/hooks/useDismiss';

interface PhotoViewerProps {
  images: string[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  label: string;
}

/**
 * Full-screen photo viewer. Photos sit side by side in a native swipe strip (one per screen, snaps into place),
 * every photo fills the screen whatever its shape, and the top bar always says which one you are on ("4 / 6").
 * Esc and the arrow keys work on a keyboard; the close button is thumb-sized.
 */
export function PhotoViewer({ images, index, onIndex, onClose, label }: PhotoViewerProps) {
  const strip = useRef<HTMLDivElement>(null);
  const raf = useRef(0);
  const frame = useRef<HTMLDivElement>(null);
  const total = images.length;

  const goTo = useCallback((i: number, smooth = true) => {
    const el = strip.current;
    if (!el) return;
    el.scrollTo({ left: i * el.clientWidth, behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  // Open on the tapped photo, with no slide animation.
  useEffect(() => {
    goTo(index, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on open
  }, []);

  useSheetHabits(frame, true, onClose, { anywhere: true });

  // A tap on the black around the photo closes it, like every other photo app.
  const onTap = (e: React.MouseEvent<HTMLDivElement>) => {
    const img = e.target instanceof HTMLImageElement ? e.target : null;
    if (img?.naturalWidth) {
      const box = img.getBoundingClientRect();
      const k = Math.min(box.width / img.naturalWidth, box.height / img.naturalHeight);
      const w = (img.naturalWidth * k) / 2;
      const h = (img.naturalHeight * k) / 2;
      if (Math.abs(e.clientX - box.left - box.width / 2) <= w && Math.abs(e.clientY - box.top - box.height / 2) <= h) return;
    }
    onClose();
  };

  // The page behind must not scroll while the viewer is open.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') goTo(Math.min(total - 1, index + 1));
      else if (e.key === 'ArrowLeft') goTo(Math.max(0, index - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goTo, index, onClose, total]);

  const onScroll = () => {
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      const el = strip.current;
      if (!el || !el.clientWidth) return;
      const i = Math.round(el.scrollLeft / el.clientWidth);
      if (i !== index && i >= 0 && i < total) onIndex(i);
    });
  };

  return (
    <div ref={frame} className="fixed inset-0 z-[100] flex h-dvh w-screen flex-col bg-black" role="dialog" aria-modal="true" aria-label={`${label} photos`}>
      <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-3 bg-gradient-to-b from-black/80 to-transparent px-4 pb-6 pt-[max(12px,env(safe-area-inset-top))] text-white">
        <span className="rounded-full bg-black/50 px-3.5 py-1.5 font-data text-body font-bold tabular-nums backdrop-blur-sm" aria-live="polite">
          {index + 1} / {total}
        </span>
        <button
          type="button"
          onClick={onClose}
          autoFocus
          aria-label="Close photos"
          className="flex h-11 w-11 items-center justify-center rounded-full bg-black/50 backdrop-blur-sm transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div
        ref={strip}
        onScroll={onScroll}
        onClick={onTap}
        className="flex h-full w-full snap-x snap-mandatory overflow-x-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {images.map((url, i) => (
          <div key={url + i} className="flex h-full w-full shrink-0 snap-center snap-always items-center justify-center">
            {Math.abs(i - index) <= 1 ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                {...optimizedImg(url, '100vw', { maxWidth: 1920, quality: 80 })}
                onError={fallBackToOriginal(url)}
                alt={`${label} photo ${i + 1} of ${total}`}
                className="h-full w-full select-none object-contain"
                draggable={false}
              />
            ) : null}
          </div>
        ))}
      </div>

      {total > 1 && (
        <>
          <button
            type="button"
            onClick={() => goTo(Math.max(0, index - 1))}
            aria-label="Previous photo"
            disabled={index === 0}
            className="absolute left-3 top-1/2 hidden h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm transition-colors hover:bg-white/20 disabled:opacity-30 md:flex"
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
          <button
            type="button"
            onClick={() => goTo(Math.min(total - 1, index + 1))}
            aria-label="Next photo"
            disabled={index === total - 1}
            className="absolute right-3 top-1/2 hidden h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm transition-colors hover:bg-white/20 disabled:opacity-30 md:flex"
          >
            <ChevronRight className="h-6 w-6" />
          </button>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center gap-1.5 bg-gradient-to-t from-black/70 to-transparent pb-[max(16px,env(safe-area-inset-bottom))] pt-8">
            {images.map((_, i) => (
              <span key={i} aria-hidden="true" className={`h-1.5 rounded-full transition-all ${i === index ? 'w-5 bg-white' : 'w-1.5 bg-white/45'}`} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
