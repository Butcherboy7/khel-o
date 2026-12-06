'use client';

import { useState } from 'react';
import { Images } from 'lucide-react';
import { PhotoViewer } from '@/components/customer/PhotoViewer';
import { VALORANT_PHOTOS, VALORANT_RESULT as R } from '@/challenges/valorant-5v5-xqz-result';
import { cn } from '@/lib/cn';

/** A grid of thumbnails; tapping one opens the full-screen viewer (swipe on phones, arrows and keys on a computer). */
export function ThumbGrid({ photos, label, cols = 'grid-cols-3', className, limit }: { photos: { full: string; thumb: string; alt: string }[]; label: string; cols?: string; className?: string; limit?: number }) {
  const [open, setOpen] = useState<number | null>(null);
  const shown = limit ? photos.slice(0, limit) : photos;
  return (
    <>
      <div className={cn('grid gap-1.5 md:gap-2', cols, className)}>
        {shown.map((p, i) => (
          <button
            key={p.full}
            type="button"
            onClick={() => setOpen(i)}
            aria-label={`Open photo ${i + 1} of ${photos.length}`}
            className="group relative aspect-square overflow-hidden rounded-xl bg-border/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- static photos from /public */}
            <img src={p.thumb} alt={p.alt} loading="lazy" width={640} height={640} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]" />
          </button>
        ))}
      </div>
      {open !== null && <PhotoViewer images={photos.map((p) => p.full)} index={open} onIndex={setOpen} onClose={() => setOpen(null)} label={label} />}
    </>
  );
}

/** The Valorant 5v5 photos, with the link and (on a computer) the QR code of the whole album. */
export function ValorantEventPhotos({ limit, withAlbum = true }: { limit?: number; withAlbum?: boolean }) {
  return (
    <div className="flex flex-col gap-3">
      <ThumbGrid photos={VALORANT_PHOTOS} label="Valorant 5v5" limit={limit} cols="grid-cols-3 md:grid-cols-6" />
      {withAlbum && (
        <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-3 shadow-card md:flex-row md:items-center md:p-4">
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <p className="text-body text-text-secondary">There are 300 more in the shared album.</p>
            <a href={R.albumUrl} target="_blank" rel="noopener noreferrer" className="btn-depth inline-flex min-h-[48px] w-fit items-center gap-2 rounded-xl bg-primary px-5 font-bold text-white">
              <Images className="h-5 w-5" aria-hidden /> See all photos
            </a>
          </div>
          <figure className="hidden flex-none items-center gap-3 md:flex">
            {/* eslint-disable-next-line @next/next/no-img-element -- small static QR */}
            <img src={R.albumQr} alt="QR code that opens the event photo album" width={112} height={112} className="h-28 w-28 rounded-lg bg-white p-1.5" />
            <figcaption className="max-w-[9rem] text-caption text-text-secondary">Scan to open the album on your phone</figcaption>
          </figure>
        </div>
      )}
    </div>
  );
}
