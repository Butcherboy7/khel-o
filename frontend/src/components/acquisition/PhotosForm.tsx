'use client';

import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Camera, Star, Trash2 } from 'lucide-react';
import { Section, btnSoft, inputCls } from './bits';
import { cn } from '@/lib/cn';
import { PHOTO_CATEGORIES, PHOTO_SOURCES } from '@/lib/acquisition/words';
import { uploadPhoto, type Draft, type Listing, type PhotoDraft, type PhotoSource, type WsPhotoCategory } from '@/lib/api/acquisition';

interface P { cafeId: string; eff: Listing; canEdit: boolean; update: (d: Draft) => void; status?: React.ReactNode; onError: (m: string) => void }
const MAX = 10;

/** Shrink big phone photos before upload: 1600px longest side, JPEG. Falls back to the original if the browser can't. */
async function shrink(file: File): Promise<File> {
  try {
    if (file.size < 600_000) return file;
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob: Blob | null = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
    return blob ? new File([blob], 'photo.jpg', { type: 'image/jpeg' }) : file;
  } catch { return file; }
}

export function PhotosForm({ cafeId, eff, canEdit, update, status, onError }: P) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(0);
  const photos = eff.photos;
  const save = (next: PhotoDraft[]) => update({ photos: next.map((p, i) => ({ ...p, order: i })) });

  const add = async (files: FileList | null) => {
    if (!files || !files.length) return;
    const room = MAX - photos.length;
    const list = Array.from(files).filter((f) => f.type.startsWith('image/')).slice(0, Math.max(0, room));
    if (!list.length) { onError(room <= 0 ? `A café can have ${MAX} photos at most.` : 'Please pick photos (JPG, PNG or WebP).'); return; }
    setBusy((b) => b + list.length);
    const added: PhotoDraft[] = [];
    for (const f of list) {
      try { added.push({ url: await uploadPhoto(cafeId, await shrink(f)), category: 'other', source: null, order: photos.length + added.length }); }
      catch (e) { onError((e as Error).message); }
      finally { setBusy((b) => b - 1); }
    }
    if (added.length) save([...photos, ...added]);
  };
  const patch = (i: number, p: Partial<PhotoDraft>) => save(photos.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const setCover = (i: number) => save(photos.map((x, j) => ({ ...x, cover: j === i })));
  const move = (i: number, d: -1 | 1) => { const n = [...photos]; const t = i + d; if (t < 0 || t >= n.length) return; [n[i], n[t]] = [n[t], n[i]]; save(n); };
  const missingSource = photos.filter((p) => !p.source).length;

  return (
    <Section id="sec-photos" title="C · Photos" hint="Only photos the owner allows us to use. Up to 10." status={status}>
      <div className="mb-4 rounded-xl bg-surface p-3 text-caption text-text-secondary">
        Ask the owner to send photos on WhatsApp, then add them here. For every photo, say where it came from. Photos marked <b>Permission pending</b> are saved but not shown to gamers.
      </div>
      {canEdit && (
        <div className="mb-4">
          <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" aria-label="Choose photos" onChange={(e) => { void add(e.target.files); e.target.value = ''; }} />
          <button type="button" data-check="photos" className={btnSoft} disabled={photos.length >= MAX || busy > 0} onClick={() => input.current?.click()}><Camera className="h-4 w-4" /> {busy ? `Uploading ${busy}…` : 'Add photos'}</button>
          <span className="ml-3 text-caption text-text-secondary">{photos.length}/{MAX}</span>
        </div>
      )}
      {missingSource > 0 && <p className="mb-3 rounded-lg bg-warning/10 px-3 py-2 text-caption text-text-primary" role="status">{missingSource} photo{missingSource > 1 ? 's need' : ' needs'} a “where it came from”.</p>}
      <ul className="grid gap-3 sm:grid-cols-2" data-testid="photo-list">
        {photos.map((p, i) => (
          <li key={p.url} className={cn('overflow-hidden rounded-xl border bg-card', p.source === 'permission_pending' ? 'border-warning/50' : 'border-border')}>
            <div className="relative aspect-[16/10] bg-surface">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt={`Photo ${i + 1}`} className="h-full w-full object-cover" loading="lazy" />
              {p.cover && <span className="absolute left-2 top-2 rounded-full bg-primary px-2 py-0.5 text-[11px] font-bold text-white">Cover</span>}
              {p.live && <span className="absolute right-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-semibold text-white">Already live</span>}
            </div>
            <div className="space-y-2 p-3">
              <select aria-label="What the photo shows" className={inputCls} disabled={!canEdit} value={p.category} onChange={(e) => patch(i, { category: e.target.value as WsPhotoCategory })}>
                {PHOTO_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
              <select aria-label="Where the photo came from" className={cn(inputCls, !p.source && 'border-warning')} disabled={!canEdit} value={p.source ?? ''} onChange={(e) => patch(i, { source: (e.target.value || null) as PhotoSource | null })}>
                <option value="">Where did it come from?</option>
                {PHOTO_SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
              {canEdit && (
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => setCover(i)} disabled={!!p.cover} className="inline-flex h-9 items-center gap-1 rounded-lg px-2 text-caption font-semibold text-text-secondary hover:bg-surface disabled:text-primary"><Star className="h-4 w-4" /> {p.cover ? 'Cover' : 'Make cover'}</button>
                  <span className="flex-1" />
                  <button type="button" aria-label="Move earlier" onClick={() => move(i, -1)} disabled={i === 0} className="rounded-lg p-2 hover:bg-surface disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
                  <button type="button" aria-label="Move later" onClick={() => move(i, 1)} disabled={i === photos.length - 1} className="rounded-lg p-2 hover:bg-surface disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
                  <button type="button" aria-label="Remove photo" onClick={() => save(photos.filter((_, j) => j !== i))} className="rounded-lg p-2 text-error hover:bg-surface"><Trash2 className="h-4 w-4" /></button>
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}
