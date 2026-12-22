'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Camera, ImagePlus, Loader2, Star, Trash2 } from 'lucide-react';
import { Section, btnPrimary, btnSoft, inputCls } from './bits';
import { cn } from '@/lib/cn';
import { PHOTO_CATEGORIES, PHOTO_SOURCES } from '@/lib/acquisition/words';
import { uploadPhoto, type Draft, type Listing, type PhotoDraft, type PhotoSource, type WsPhotoCategory } from '@/lib/api/acquisition';

interface P { cafeId: string; eff: Listing; canEdit: boolean; update: (d: Draft) => void; status?: React.ReactNode; onError: (m: string) => void }
const MAX = 10;
const OK_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const LAST_SOURCE = 'acq-last-photo-source';

/** Shrink big phone photos (1600px longest side, JPEG) and turn iPhone HEIC into JPEG. Falls back to the original. */
export async function shrink(file: File): Promise<File> {
  try {
    if (file.size < 600_000 && OK_TYPES.includes(file.type)) return file;
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob: Blob | null = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
    return blob ? new File([blob], 'photo.jpg', { type: 'image/jpeg' }) : file;
  } catch { return file; }
}

const readLast = (): PhotoSource | null => { try { return localStorage.getItem(LAST_SOURCE) as PhotoSource | null; } catch { return null; } };
const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

export function PhotosForm({ cafeId, eff, canEdit, update, status, onError }: P) {
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<string[]>([]); // local previews while uploading
  const [drag, setDrag] = useState(false);
  const [tallCover, setTallCover] = useState(false);
  const [last, setLast] = useState<PhotoSource | null>(null);
  useEffect(() => setLast(readLast()), []);
  const photos = eff.photos;
  const latest = useRef(photos);
  latest.current = photos;
  // The first photo is the cover until the intern picks another one.
  const save = (next: PhotoDraft[]) => {
    const hasCover = next.some((p) => p.cover && p.category !== 'price_menu');
    const first = next.findIndex((p) => p.category !== 'price_menu'); // the price menu is for the team, never the cover
    const out = next.map((p, i) => ({ ...p, order: i, cover: p.category !== 'price_menu' && (hasCover ? !!p.cover : i === first) }));
    latest.current = out; // two uploads finishing together must both be kept
    update({ photos: out });
  };

  const add = async (files: File[]) => {
    const imgs = files.filter((f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name));
    if (!imgs.length) { onError('Please pick photos (JPG, PNG, WebP or iPhone photos).'); return; }
    const room = MAX - latest.current.length - pending.length;
    if (room <= 0) { onError(`A café can have ${MAX} photos at most. Remove one first.`); return; }
    const list = imgs.slice(0, room);
    if (imgs.length > room) onError(`Only ${room} more fit (${MAX} at most). Added the first ${room}.`);
    const previews = list.map((f) => URL.createObjectURL(f));
    setPending((p) => [...p, ...previews]);
    // Upload side by side; each photo appears as soon as it is up.
    await Promise.all(list.map(async (f, k) => {
      try {
        const url = await uploadPhoto(cafeId, await shrink(f));
        save([...latest.current, { url, category: 'other', source: null, order: latest.current.length }]);
      } catch (e) { onError((e as Error).message); }
      finally { setPending((p) => p.filter((x) => x !== previews[k])); URL.revokeObjectURL(previews[k]); }
    }));
  };

  // Paste a photo (e.g. copied from WhatsApp Web) anywhere on the page.
  useEffect(() => {
    if (!canEdit) return;
    const on = (e: ClipboardEvent) => {
      if (isTyping(e.target)) return;
      const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'));
      if (files.length) { e.preventDefault(); void add(files); document.getElementById('sec-photos')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    };
    document.addEventListener('paste', on);
    return () => document.removeEventListener('paste', on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canEdit, cafeId]);

  const patch = (i: number, p: Partial<PhotoDraft>) => save(photos.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const setCover = (i: number) => save(photos.map((x, j) => ({ ...x, cover: j === i })));
  const move = (i: number, d: -1 | 1) => { const n = [...photos]; const t = i + d; if (t < 0 || t >= n.length) return; [n[i], n[t]] = [n[t], n[i]]; save(n); };
  const remove = (i: number) => { const gone = photos[i]; save(photos.filter((_, j) => j !== i).map((x) => (gone.cover ? { ...x, cover: false } : x))); };
  const noSource = photos.filter((p) => !p.source).length;
  const setAllSources = (s: PhotoSource) => {
    save(photos.map((p) => (p.source ? p : { ...p, source: s })));
    try { localStorage.setItem(LAST_SOURCE, s); } catch { /* private mode */ }
    setLast(s);
  };
  const sources = last ? [...PHOTO_SOURCES].sort((a, b) => (a.value === last ? -1 : b.value === last ? 1 : 0)) : PHOTO_SOURCES;
  const full = photos.length + pending.length >= MAX;

  return (
    <Section id="sec-photos" title="Photos" hint="Only photos the owner allows us to use" status={status} help="photos">
      <div
        onDragOver={(e) => { if (!canEdit) return; e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { if (!canEdit) return; e.preventDefault(); setDrag(false); void add(Array.from(e.dataTransfer.files)); }}
        className={cn('rounded-xl transition-colors', drag && 'bg-primary/5 ring-2 ring-primary')}
      >
        {canEdit && (
          <div className="mb-4">
            <input ref={input} type="file" accept="image/*,.heic,.heif" multiple className="sr-only" aria-label="Choose photos" onChange={(e) => { void add(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
            <button type="button" data-check="photos" disabled={full} onClick={() => input.current?.click()}
              className="flex w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-border bg-surface px-4 py-6 text-center hover:border-primary hover:bg-primary/5 disabled:opacity-50">
              {photos.length ? <ImagePlus className="h-6 w-6 text-primary" aria-hidden /> : <Camera className="h-7 w-7 text-primary" aria-hidden />}
              <span className="text-body font-semibold text-text-primary">{full ? `${MAX} photos added (the most a café can have)` : photos.length ? 'Add more photos' : 'Add photos'}</span>
              <span className="text-caption text-text-secondary">
                Pick several at once from your gallery, or take them now.<span className="hidden lg:inline"> You can also drag them here, or copy a photo and press Ctrl+V.</span>
              </span>
              <span className="text-caption text-text-secondary">{photos.length}/{MAX}</span>
            </button>
            <p className="mt-2 rounded-lg bg-surface px-3 py-2 text-caption text-text-secondary">Tip: turn your phone sideways. The first photo is the cover, so make it a wide shot of the whole room. Then add the PCs or consoles, the entrance and the price board.</p>
            {tallCover && <p className="mt-2 rounded-lg border border-warning/50 bg-warning/10 px-3 py-2 text-caption text-text-primary" role="status">The cover photo is tall. It will be cut on the website. Turn your phone sideways and take a wide one, or tap Make cover on a wide photo.</p>}
          </div>
        )}

        {canEdit && noSource > 0 && pending.length === 0 && (
          <div className="mb-4 rounded-xl border border-warning/50 bg-warning/10 p-3" role="group" aria-label="Where did the photos come from" data-testid="photo-source-all">
            <p className="text-body font-semibold text-text-primary">Where did {noSource === 1 ? 'this photo' : `these ${noSource} photos`} come from?</p>
            <p className="mb-2 text-caption text-text-secondary">One tap sets it for {noSource === 1 ? 'it' : 'all of them'}. You can change any single photo below.</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {sources.map((s, k) => (
                <button key={s.value} type="button" onClick={() => setAllSources(s.value)} className={cn(k === 0 && last ? btnPrimary : btnSoft, 'h-auto min-h-11 justify-start py-2 text-left')}>
                  <span><span className="block">{s.label}</span><span className={cn('block text-caption font-normal', k === 0 && last ? 'text-white/80' : 'text-text-secondary')}>{k === 0 && last ? 'Same as last time' : s.hint}</span></span>
                </button>
              ))}
            </div>
          </div>
        )}

        <ul className="grid grid-cols-2 gap-3 lg:grid-cols-2" data-testid="photo-list">
          {photos.map((p, i) => (
            <li key={p.url} className={cn('overflow-hidden rounded-xl border bg-card', p.source === 'permission_pending' ? 'border-warning/50' : 'border-border')}>
              <div className="relative aspect-[16/10] bg-surface">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt={`Photo ${i + 1}`} className="h-full w-full object-cover" loading="lazy" onLoad={p.cover ? (e) => setTallCover(e.currentTarget.naturalHeight > e.currentTarget.naturalWidth * 1.05) : undefined} />
                {p.cover && <span className="absolute left-2 top-2 rounded-full bg-primary px-2 py-0.5 text-[11px] font-bold text-white">Cover</span>}
                {p.live && <span className="absolute right-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-semibold text-white">Already live</span>}
              </div>
              <div className="space-y-2 p-2 sm:p-3">
                <select aria-label="What the photo shows" className={cn(inputCls, 'h-10 text-caption sm:text-body')} disabled={!canEdit} value={p.category} onChange={(e) => patch(i, { category: e.target.value as WsPhotoCategory })}>
                  {PHOTO_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
                <select aria-label="Where the photo came from" className={cn(inputCls, 'h-10 text-caption sm:text-body', !p.source && 'border-warning')} disabled={!canEdit} value={p.source ?? ''} onChange={(e) => patch(i, { source: (e.target.value || null) as PhotoSource | null })}>
                  <option value="">Where did it come from?</option>
                  {PHOTO_SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
                {canEdit && (
                  <div className="flex items-center">
                    <button type="button" onClick={() => setCover(i)} disabled={!!p.cover || p.category === 'price_menu'} aria-label={p.cover ? 'This is the cover' : 'Make cover'} className="inline-flex h-9 items-center gap-1 rounded-lg px-1.5 text-caption font-semibold text-text-secondary hover:bg-surface disabled:text-primary"><Star className="h-4 w-4" /><span className="hidden sm:inline">{p.cover ? 'Cover' : 'Make cover'}</span></button>
                    <span className="flex-1" />
                    <button type="button" aria-label="Move earlier" onClick={() => move(i, -1)} disabled={i === 0} className="rounded-lg p-2 hover:bg-surface disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
                    <button type="button" aria-label="Move later" onClick={() => move(i, 1)} disabled={i === photos.length - 1} className="rounded-lg p-2 hover:bg-surface disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
                    <button type="button" aria-label="Remove photo" onClick={() => remove(i)} className="rounded-lg p-2 text-error hover:bg-surface"><Trash2 className="h-4 w-4" /></button>
                  </div>
                )}
              </div>
            </li>
          ))}
          {pending.map((src) => (
            <li key={src} className="overflow-hidden rounded-xl border border-border bg-card" aria-label="Uploading photo">
              <div className="relative aspect-[16/10] bg-surface">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={src} alt="" className="h-full w-full object-cover opacity-50" />
                <span className="absolute inset-0 flex items-center justify-center gap-2 text-caption font-semibold text-text-primary"><Loader2 className="h-4 w-4 animate-spin" /> Uploading…</span>
              </div>
            </li>
          ))}
        </ul>
        {photos.length === 0 && pending.length === 0 && (
          <p className="text-caption text-text-secondary">Ask the owner to send photos on WhatsApp, save them to your phone, then add them here. Photos marked <b>Permission pending</b> are saved but not shown to gamers.</p>
        )}
      </div>
    </Section>
  );
}
