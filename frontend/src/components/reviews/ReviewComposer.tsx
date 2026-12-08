'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { Camera, Check, Star, X } from 'lucide-react';
import { QuickSignIn } from '@/components/auth/QuickSignIn';
import { ApiError } from '@/lib/api/errors';
import { checkKindness, createReview, uploadReviewPhoto } from '@/lib/api/reviews';
import { trackAction } from '@/lib/api/analyticsEvents';
import { useAuthStore } from '@/store/authStore';
import { cn } from '@/lib/cn';

type Span = { start: number; end: number };
const KIND = 'Keep it kind. Please change the underlined words and post again.';
const MAX_PHOTOS = 3;
const PROMPTS = ['', 'Sorry it was bad. What went wrong?', 'What could be better?', 'What was it like?', 'What did you like?', 'What made it great?'];

/** The text with the unkind words underlined, drawn behind a transparent textarea so it lines up exactly. */
function Backdrop({ text, spans }: { text: string; spans: Span[] }) {
  const parts: React.ReactNode[] = [];
  let at = 0;
  spans.forEach((s, i) => {
    parts.push(text.slice(at, s.start));
    parts.push(<mark key={i} className="rounded-sm bg-error/10 text-transparent underline decoration-error decoration-wavy decoration-2 underline-offset-4">{text.slice(s.start, s.end)}</mark>);
    at = s.end;
  });
  parts.push(text.slice(at));
  return <>{parts}{'\n'}</>;
}

/**
 * Write first, sign in only to post. The draft survives the sign-in. Words that are not kind are
 * underlined as you type, and the server checks again before anything is saved.
 */
export function ReviewComposer({ cafeId, subject, label, onPosted }: { cafeId?: string; subject?: string; label: string; onPosted?: () => void }) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const router = useRouter();
  const qc = useQueryClient();
  const draftKey = `khelo.review.draft.${subject ?? cafeId}`;
  const [rating, setRating] = useState(0);
  const [text, setText] = useState('');
  const [spans, setSpans] = useState<Span[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [signIn, setSignIn] = useState(false);
  const [done, setDone] = useState(false);
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [forPhoto, setForPhoto] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const back = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);

  // bring back a draft (typed before signing in, or before a reload)
  useEffect(() => {
    try {
      const d = JSON.parse(localStorage.getItem(draftKey) ?? 'null') as { rating: number; text: string } | null;
      if (d) { setRating(d.rating); setText(d.text); }
    } catch { /* private window */ }
  }, [draftKey]);
  useEffect(() => {
    try { localStorage.setItem(draftKey, JSON.stringify({ rating, text })); } catch { /* ignore */ }
  }, [draftKey, rating, text]);

  // underline as you type (waits a moment so it does not flicker)
  useEffect(() => {
    if (!text.trim()) { setSpans([]); return; }
    const t = window.setTimeout(() => { checkKindness(text).then((r) => setSpans(r.flags)).catch(() => undefined); }, 350);
    return () => window.clearTimeout(t);
  }, [text]);

  const submit = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      await createReview({ ...(subject ? { subject } : { cafeId }), rating, comment: text.trim() || undefined, ...(photos.length ? { photos } : {}) });
      try { localStorage.removeItem(draftKey); } catch { /* ignore */ }
      trackAction('review_posted', { subject: subject ?? 'cafe', rating });
      setDone(true);
      // A stars-only review counts too: show it everywhere straight away.
      void qc.invalidateQueries({ queryKey: ['subject-reviews'] });
      router.refresh();
      onPosted?.();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'REVIEW_UNKIND') {
        setSpans(Array.isArray(e.details) ? (e.details as Span[]) : []);
        setError(KIND);
      } else if (e instanceof ApiError && e.code === 'REVIEW_ALREADY_EXISTS') {
        setError('You have already reviewed this. Thank you!');
      } else {
        setError(e instanceof ApiError ? e.message : 'Could not post that. Try again.');
      }
    } finally {
      setBusy(false);
    }
  }, [cafeId, subject, rating, text, photos, draftKey, onPosted, qc, router]);

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    setError('');
    try {
      const room = MAX_PHOTOS - photos.length;
      const urls: string[] = [];
      for (const f of Array.from(files).slice(0, room)) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) { setError('Photos must be JPEG, PNG or WebP.'); continue; }
        if (f.size > 10 * 1024 * 1024) { setError('That photo is too big (10 MB is the most).'); continue; }
        urls.push(await uploadReviewPhoto(f));
      }
      setPhotos((p) => [...p, ...urls].slice(0, MAX_PHOTOS));
    } catch {
      setError('Could not upload that photo. Try again.');
    } finally {
      setUploading(false);
      if (picker.current) picker.current.value = '';
    }
  }

  function pickPhotos() {
    if (!isAuthenticated) { setForPhoto(true); setSignIn(true); return; }
    picker.current?.click();
  }

  function post() {
    if (rating < 1) { setError('Tap a star first.'); return; }
    if (spans.length) { setError(KIND); return; }
    if (!isAuthenticated) { setSignIn(true); return; }
    void submit();
  }

  if (done) {
    return (
      <div role="status" className="flex flex-col items-center gap-2 rounded-2xl border border-border bg-card p-6 text-center shadow-card">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-success/15 text-success"><Check className="h-6 w-6" aria-hidden /></span>
        <p className="font-heading text-h3 font-bold text-text-primary">Thank you. Your review is live.</p>
        <p className="text-body text-text-secondary">It helps the next gamer pick where to play. We are a small startup, so thank you for trusting us.</p>
        <a
          href={`https://wa.me/?text=${encodeURIComponent(`I just reviewed ${label} on KHEL-O. Find and book gaming cafés here: ${typeof window !== 'undefined' ? window.location.origin : 'https://khel-o.com'}`)}`}
          target="_blank" rel="noopener noreferrer"
          className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#25D366] px-4 font-bold text-[#06210F]"
        >
          Share KHEL-O with your friends
        </a>
      </div>
    );
  }

  return (
    <section aria-label={`Review ${label}`} className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-card md:p-5">
      <h2 className="font-heading text-h3 font-bold text-text-primary">How was {label}?</h2>
      <div role="radiogroup" aria-label="Your rating" className="flex gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? 's' : ''}`} onClick={() => { setRating(n); setError(''); }}
            className="flex h-12 w-12 items-center justify-center rounded-xl transition-transform active:scale-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
            <Star className={cn('h-8 w-8 transition-colors', n <= rating ? 'fill-amber-400 text-amber-400' : 'text-border')} aria-hidden />
          </button>
        ))}
      </div>

      <div className="relative">
        <div ref={back} aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap break-words rounded-xl border border-transparent px-3 py-2.5 text-body text-transparent">
          <Backdrop text={text} spans={spans} />
        </div>
        <label htmlFor="review-text" className="sr-only">Your review</label>
        <textarea
          id="review-text" ref={field} value={text} rows={4} maxLength={1000}
          onChange={(e) => { setText(e.target.value); if (error) setError(''); }}
          onScroll={(e) => { if (back.current) back.current.scrollTop = e.currentTarget.scrollTop; }}
          placeholder={PROMPTS[rating] || 'Tell the next gamer what it was like (optional)'}
          aria-invalid={Boolean(spans.length)} aria-describedby={error ? 'review-err' : undefined}
          className="relative min-h-[112px] w-full resize-y rounded-xl border border-border bg-transparent px-3 py-2.5 text-body text-text-primary placeholder:text-text-secondary/70 focus:border-primary focus:outline-none"
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {photos.map((u) => (
          <div key={u} className="relative h-20 w-20 overflow-hidden rounded-xl border border-border">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={u} alt="Your photo" className="h-full w-full object-cover" />
            <button type="button" aria-label="Remove photo" onClick={() => setPhotos((p) => p.filter((x) => x !== u))}
              className="absolute right-0.5 top-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/70 text-white"><X className="h-3.5 w-3.5" aria-hidden /></button>
          </div>
        ))}
        {photos.length < MAX_PHOTOS && (
          <>
            <input ref={picker} type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" aria-label="Add photos" onChange={(e) => void addPhotos(e.target.files)} />
            <button type="button" disabled={uploading} onClick={pickPhotos}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-dashed border-border px-4 font-bold text-text-primary disabled:opacity-60">
              <Camera className="h-5 w-5" aria-hidden /> {uploading ? 'Uploading…' : photos.length ? 'Add another photo' : 'Add photos of the café'}
            </button>
          </>
        )}
      </div>
      {(error || spans.length > 0) && (
        <p id="review-err" role="alert" className="text-caption font-semibold text-error">{error || KIND}</p>
      )}
      <button type="button" onClick={post} disabled={busy} className="btn-depth min-h-[48px] rounded-xl bg-primary px-5 font-bold text-white disabled:opacity-60">
        {busy ? 'Posting…' : isAuthenticated ? 'Post review' : 'Post review (sign in takes a tap)'}
      </button>
      {signIn && (
        <QuickSignIn title={forPhoto ? 'Sign in to add photos' : 'Sign in to post'} line="Your review stays here while you sign in." onClose={() => { setSignIn(false); setForPhoto(false); }} onSignedIn={() => { setSignIn(false); if (forPhoto) { setForPhoto(false); window.setTimeout(() => picker.current?.click(), 150); } else void submit(); }} />
      )}
    </section>
  );
}
