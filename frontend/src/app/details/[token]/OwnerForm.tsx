'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Check, ChevronLeft, ChevronRight, Gamepad2, ImagePlus, Loader2, Minus, Monitor, Plus, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { shrink } from '@/components/acquisition/PhotosForm';
import type { ApiError } from '@/lib/api/errors';
import {
  getOwnerForm, saveOwnerForm, submitOwnerForm, uploadOwnerPhoto,
  type OwnerAnswers, type OwnerFormData, type OwnerItem, type OwnerKind,
} from '@/lib/api/ownerForm';

// ------------------------------------------------------------------ words
const GAMING: { kind: OwnerKind; label: string; hint: string }[] = [
  { kind: 'pc', label: 'Gaming PCs', hint: 'Computers for games' },
  { kind: 'ps5', label: 'PS5', hint: 'PlayStation 5 / Slim / Pro' },
  { kind: 'ps4', label: 'PS4', hint: 'PlayStation 4 / Pro' },
  { kind: 'xbox', label: 'Xbox', hint: 'Any Xbox' },
  { kind: 'switch', label: 'Nintendo Switch', hint: '' },
  { kind: 'other_console', label: 'Other console', hint: '' },
];
const EXTRA: { kind: OwnerKind; label: string }[] = [
  { kind: 'vr', label: 'VR' }, { kind: 'racing', label: 'Racing simulator' }, { kind: 'snooker', label: 'Snooker' },
  { kind: 'pool', label: 'Pool' }, { kind: 'foosball', label: 'Foosball' }, { kind: 'air_hockey', label: 'Air hockey' },
  { kind: 'table_tennis', label: 'Table tennis' }, { kind: 'carrom', label: 'Carrom' },
];
const LABEL: Record<string, string> = Object.fromEntries([...GAMING, ...EXTRA].map((x) => [x.kind, x.label]));
const CONSOLE = new Set<OwnerKind>(['ps5', 'ps4', 'xbox', 'switch', 'other_console']);
const PRICE_CHIPS = [40, 50, 60, 70, 80, 100, 120, 150, 200];
const GPUS = ['GTX 1650', 'GTX 1660', 'RTX 3050', 'RTX 3060', 'RTX 4060', 'RTX 4070', 'RTX 4080 / 4090'];
const HZ = [60, 75, 144, 165, 240];
const PC_GAMES = ['Valorant', 'CS2', 'GTA V', 'Fortnite', 'PUBG PC', 'Apex Legends', 'Call of Duty', 'Dota 2', 'Minecraft', 'Roblox'];
const CONSOLE_GAMES = ['EA FC 25', 'GTA V', 'Tekken 8', 'Call of Duty', 'Fortnite', 'Mortal Kombat 1', 'WWE 2K', 'Spider-Man 2', 'NBA 2K', 'Gran Turismo 7'];
const OPEN = ['09:00', '10:00', '11:00', '12:00', '13:00'];
const CLOSE = ['21:00', '22:00', '23:00', '00:00', '01:00', '02:00'];
const DAYS = ['none', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const PHOTO_SLOTS = [
  { cat: 'exterior', label: 'Outside / name board', tip: 'So gamers can find you' },
  { cat: 'interior', label: 'Inside the café', tip: 'Seating, lights, the room' },
  { cat: 'pc', label: 'PC setups', tip: 'A row of PCs, one close-up' },
  { cat: 'playstation', label: 'Consoles', tip: 'TV + console + controllers' },
  { cat: 'other_activity', label: 'Anything else', tip: 'VR, pool, food…' },
];
const fmtTime = (t: string) => { const [h, m] = t.split(':').map(Number); const ap = h >= 12 ? 'PM' : 'AM'; const hh = h % 12 || 12; return `${hh}${m ? `:${String(m).padStart(2, '0')}` : ''} ${ap}`; };
const STEPS = ['have', 'prices', 'details', 'games', 'timings', 'photos', 'you'] as const;
type Step = (typeof STEPS)[number];
const TITLE: Record<Step, string> = {
  have: 'What do you have?', prices: 'Price per hour', details: 'A few details', games: 'Which games?',
  timings: 'When are you open?', photos: 'Add photos', you: 'Last step',
};

// ------------------------------------------------------------------ bits
const chip = (on: boolean) => cn('min-h-11 rounded-full border px-4 text-body font-semibold transition-colors',
  on ? 'border-primary bg-primary text-white' : 'border-border bg-card text-text-primary active:bg-surface');
const input = 'h-12 w-full rounded-xl border border-border bg-card px-4 text-body text-text-primary placeholder:text-text-secondary focus:border-primary focus:outline-none';
const primaryBtn = 'btn-depth inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-primary px-6 text-body font-bold text-white disabled:opacity-40';
const ghostBtn = 'inline-flex h-12 items-center justify-center gap-1 rounded-2xl px-4 text-body font-semibold text-text-secondary active:bg-surface';

function Stepper({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  return (
    <div className="flex items-center gap-2" role="group" aria-label={`How many ${label}`}>
      <button type="button" aria-label={`One less ${label}`} disabled={value <= 0} onClick={() => onChange(Math.max(0, value - 1))}
        className="grid h-11 w-11 place-items-center rounded-full border border-border bg-card text-text-primary disabled:opacity-30"><Minus className="h-5 w-5" /></button>
      <input aria-label={`Number of ${label}`} inputMode="numeric" className="h-11 w-14 rounded-xl border border-border bg-card text-center font-data text-h3 text-text-primary"
        value={value || ''} placeholder="0" onChange={(e) => onChange(Math.min(200, Number(e.target.value.replace(/\D/g, '')) || 0))} />
      <button type="button" aria-label={`One more ${label}`} onClick={() => onChange(Math.min(200, value + 1))}
        className="grid h-11 w-11 place-items-center rounded-full bg-primary text-white"><Plus className="h-5 w-5" /></button>
    </div>
  );
}

function Skip({ onClick, children = 'Skip, I’ll tell KHEL-O later' }: { onClick: () => void; children?: React.ReactNode }) {
  return <button type="button" onClick={onClick} className="mt-2 w-full py-3 text-center text-caption font-semibold text-text-secondary underline-offset-4 hover:underline">{children}</button>;
}

// ------------------------------------------------------------------ form
export function OwnerForm({ token }: { token: string }) {
  const [data, setData] = useState<OwnerFormData | null>(null);
  const [err, setErr] = useState('');
  const [a, setA] = useState<OwnerAnswers | null>(null);
  const [step, setStep] = useState<Step | 'intro' | 'review' | 'done'>('intro');
  const [save, setSave] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [uploading, setUploading] = useState<Record<string, number>>({});
  const [consent, setConsent] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendErr, setSendErr] = useState('');
  const [skipped, setSkipped] = useState<string[]>([]);
  const [customGame, setCustomGame] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef<OwnerAnswers | null>(null);
  const fileFor = useRef<string>('other');
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    getOwnerForm(token)
      .then((d) => { setData(d); setA(d.answers); latest.current = d.answers; if (d.submittedAt) setStep('done'); })
      .catch((e: ApiError) => setErr(e?.message || 'This link doesn’t work. Ask KHEL-O on WhatsApp for a new one.'));
  }, [token]);

  // Save a second after the last change; nothing is lost if they close the page.
  const persist = useCallback(async () => {
    if (!latest.current) return;
    setSave('saving');
    try { await saveOwnerForm(token, latest.current); setSave('saved'); } catch { setSave('error'); }
  }, [token]);
  const update = useCallback((fn: (x: OwnerAnswers) => OwnerAnswers) => {
    setA((cur) => {
      if (!cur) return cur;
      const next = fn(cur);
      latest.current = next;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void persist(), 1000);
      return next;
    });
  }, [persist]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const items = useMemo(() => a?.items ?? [], [a]);
  const item = (k: OwnerKind) => items.find((i) => i.kind === k);
  const have = items.filter((i) => i.qty > 0);
  const hasPc = have.some((i) => i.kind === 'pc');
  const hasConsole = have.some((i) => CONSOLE.has(i.kind));
  const setItem = (k: OwnerKind, patch: Partial<OwnerItem>) => update((x) => {
    const found = x.items.find((i) => i.kind === k);
    const base: OwnerItem = found ?? { kind: k, qty: 0, price: null, perPerson: CONSOLE.has(k) };
    const next = { ...base, ...patch };
    return { ...x, items: found ? x.items.map((i) => (i.kind === k ? next : i)) : [...x.items, next] };
  });

  // Steps that have nothing to ask are skipped (no PCs or consoles = no details step).
  const flow = useMemo(() => STEPS.filter((s) => (s === 'prices' ? have.length > 0 : s === 'details' ? hasPc || hasConsole : true)), [have.length, hasPc, hasConsole]);
  const idx = typeof step === 'string' ? flow.indexOf(step as Step) : -1;
  const go = (d: 1 | -1) => {
    void persist();
    if (step === 'intro') return setStep(flow[0]);
    const i = flow.indexOf(step as Step);
    if (d === 1 && i === flow.length - 1) return setStep('review');
    if (d === -1 && i === 0) return setStep('intro');
    setStep(flow[i + d]);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const missing = useMemo(() => {
    if (!a) return [] as { what: string; step: Step }[];
    const m: { what: string; step: Step }[] = [];
    if (!have.length) m.push({ what: 'What you have (PCs, consoles…)', step: 'have' });
    have.forEach((i) => { if (!i.price) m.push({ what: `${LABEL[i.kind]} price`, step: 'prices' }); });
    if (hasPc && !item('pc')?.gpu) m.push({ what: 'PC graphics card', step: 'details' });
    if (!(a.open24h || (a.openingTime && a.closingTime))) m.push({ what: 'Opening hours', step: 'timings' });
    if (!a.photos.length) m.push({ what: 'Photos', step: 'photos' });
    if (!a.whatsapp) m.push({ what: 'WhatsApp number', step: 'you' });
    return m;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a]);

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const cat = fileFor.current;
    for (const f of Array.from(files).slice(0, 12)) {
      const id = `${Date.now()}-${Math.random()}`;
      setUploading((u) => ({ ...u, [id]: 1 }));
      try {
        const url = await uploadOwnerPhoto(token, await shrink(f));
        update((x) => ({ ...x, photos: [...x.photos, { url, category: cat }] }));
      } catch {
        setSendErr('A photo didn’t upload. Check your internet and try again.');
      } finally {
        setUploading((u) => { const n = { ...u }; delete n[id]; return n; });
      }
    }
  };

  const submit = async () => {
    if (!a) return;
    setSending(true); setSendErr('');
    try {
      const r = await submitOwnerForm(token, a, consent);
      setSkipped(r.skipped); setStep('done'); window.scrollTo({ top: 0 });
    } catch (e) {
      setSendErr((e as ApiError)?.message || 'Couldn’t send. Check your internet and try again.');
    } finally { setSending(false); }
  };

  if (err) return <Shell><div className="rounded-2xl border border-border bg-card p-6 text-center"><p className="text-h3 text-text-primary">Link not working</p><p className="mt-2 text-body text-text-secondary">{err}</p></div></Shell>;
  if (!data || !a) return <Shell><div className="flex justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-primary" aria-label="Loading" /></div></Shell>;
  const busyUploads = Object.keys(uploading).length;

  // ------------------------------------------------------------------ screens
  if (step === 'intro') return (
    <Shell>
      <p className="text-caption font-semibold uppercase tracking-wide text-primary">KHEL-O café details</p>
      <h1 className="mt-2 font-heading text-[28px] font-bold leading-tight text-text-primary">Hi {data.cafe.name}!</h1>
      <p className="mt-3 text-body text-text-secondary">Tell gamers in {data.cafe.city} what you have, so they can find and book you on KHEL-O.</p>
      <ul className="mt-6 space-y-3 text-body text-text-primary">
        {['Takes 3–4 minutes. Mostly taps.', 'Skip anything you don’t know.', 'It saves by itself. Close and come back any time.', 'We check everything with you before it goes live.'].map((t) => (
          <li key={t} className="flex gap-3"><Check className="mt-0.5 h-5 w-5 shrink-0 text-primary" />{t}</li>
        ))}
      </ul>
      <BottomBar><button type="button" onClick={() => go(1)} className={cn(primaryBtn, 'w-full')}>Start <ChevronRight className="h-5 w-5" /></button></BottomBar>
    </Shell>
  );

  if (step === 'done') return (
    <Shell>
      <div className="py-6 text-center">
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-primary text-white"><Check className="h-8 w-8" /></div>
        <h1 className="mt-5 font-heading text-[26px] font-bold text-text-primary">Thank you!</h1>
        <p className="mt-2 text-body text-text-secondary">We got {data.cafe.name}’s details. KHEL-O will check them and message you on WhatsApp before your café goes live.</p>
        {skipped.length > 0 && (
          <p className="mt-4 rounded-xl bg-surface p-3 text-caption text-text-secondary">We’ll ask you later about: {skipped.join(', ')}.</p>
        )}
        <button type="button" onClick={() => setStep('review')} className={cn(ghostBtn, 'mt-6')}>Change something</button>
      </div>
    </Shell>
  );

  if (step === 'review') return (
    <Shell>
      <Progress at={flow.length} of={flow.length} save={save} />
      <h1 className="mt-4 font-heading text-[26px] font-bold text-text-primary">Almost done</h1>
      {missing.length > 0 ? (
        <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <p className="text-body font-semibold text-amber-900">You skipped these. Add now? (optional)</p>
          <ul className="mt-2 divide-y divide-amber-200">
            {missing.map((m) => (
              <li key={m.what} className="flex items-center justify-between gap-3 py-2">
                <span className="text-body text-amber-950">{m.what}</span>
                <button type="button" onClick={() => setStep(m.step)} className="h-10 rounded-full bg-white px-4 text-caption font-bold text-amber-900 shadow-sm">Add</button>
              </li>
            ))}
          </ul>
        </div>
      ) : <p className="mt-3 text-body text-text-secondary">Everything is filled in. Nice!</p>}
      <Summary a={a} />
      <label className="mt-6 flex items-start gap-3 rounded-2xl border border-border bg-card p-4">
        <input type="checkbox" className="mt-1 h-6 w-6 shrink-0 accent-[var(--color-primary,#d9442f)]" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span className="text-body text-text-primary">These details are correct, and KHEL-O may show them and these photos on its website.</span>
      </label>
      {sendErr && (
        <p className="mt-3 flex items-center justify-between gap-3 text-caption font-semibold text-red-700" role="alert">
          <span>{sendErr}</span>
          {/WhatsApp|Instagram/.test(sendErr) && <button type="button" onClick={() => { setSendErr(''); setStep('you'); }} className="h-10 shrink-0 rounded-full bg-red-50 px-4 text-red-800">Fix it</button>}
        </p>
      )}
      <BottomBar>
        <button type="button" onClick={() => setStep(flow[flow.length - 1])} className={ghostBtn}><ChevronLeft className="h-5 w-5" /> Back</button>
        <button type="button" disabled={!consent || sending || busyUploads > 0} onClick={submit} className={cn(primaryBtn, 'flex-1')}>
          {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="h-5 w-5" />} Send to KHEL-O
        </button>
      </BottomBar>
    </Shell>
  );

  const s = step as Step;
  return (
    <Shell>
      <Progress at={idx + 1} of={flow.length} save={save} />
      <h1 className="mt-4 font-heading text-[26px] font-bold leading-tight text-text-primary">{TITLE[s]}</h1>

      {s === 'have' && (
        <div className="mt-2">
          <p className="text-body text-text-secondary">Tap + for each thing you have. Leave the rest at 0.</p>
          <div className="mt-4 space-y-2">
            {GAMING.map((g) => {
              const q = item(g.kind)?.qty ?? 0;
              return (
                <div key={g.kind} className={cn('flex items-center gap-3 rounded-2xl border p-3', q ? 'border-primary bg-primary/5' : 'border-border bg-card')}>
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-surface text-text-primary">{g.kind === 'pc' ? <Monitor className="h-5 w-5" /> : <Gamepad2 className="h-5 w-5" />}</span>
                  <div className="min-w-0 flex-1"><p className="text-body font-bold text-text-primary">{g.label}</p>{g.hint && <p className="truncate text-caption text-text-secondary">{g.hint}</p>}</div>
                  <Stepper value={q} label={g.label} onChange={(n) => setItem(g.kind, { qty: n })} />
                </div>
              );
            })}
          </div>
          <p className="mb-2 mt-6 text-body font-semibold text-text-primary">Anything else? Tap to add.</p>
          <div className="flex flex-wrap gap-2">
            {EXTRA.map((x) => {
              const q = item(x.kind)?.qty ?? 0;
              return <button key={x.kind} type="button" aria-pressed={q > 0} className={chip(q > 0)} onClick={() => setItem(x.kind, { qty: q ? 0 : 1 })}>{q > 0 && <Check className="mr-1 inline h-4 w-4" />}{x.label}</button>;
            })}
          </div>
          {EXTRA.some((x) => (item(x.kind)?.qty ?? 0) > 0) && (
            <div className="mt-3 space-y-2">
              {EXTRA.filter((x) => (item(x.kind)?.qty ?? 0) > 0).map((x) => (
                <div key={x.kind} className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card p-3">
                  <p className="text-body font-semibold text-text-primary">How many {x.label.toLowerCase()}?</p>
                  <Stepper value={item(x.kind)?.qty ?? 0} label={x.label} onChange={(n) => setItem(x.kind, { qty: n })} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {s === 'prices' && (
        <div className="mt-2 space-y-4">
          <p className="text-body text-text-secondary">Your normal price for one hour. Not sure? Leave it empty.</p>
          {have.map((i) => (
            <div key={i.kind} className="rounded-2xl border border-border bg-card p-4">
              <p className="text-body font-bold text-text-primary">{LABEL[i.kind]} <span className="font-normal text-text-secondary">· {i.qty}</span></p>
              <div className="mt-3 flex items-center gap-2">
                <span className="text-h3 font-bold text-text-primary">₹</span>
                <input aria-label={`${LABEL[i.kind]} price per hour`} inputMode="numeric" className={cn(input, 'w-32 font-data text-h3')} placeholder="0"
                  value={i.price ?? ''} onChange={(e) => setItem(i.kind, { price: Number(e.target.value.replace(/\D/g, '')) || null })} />
                <span className="text-body text-text-secondary">per hour</span>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {PRICE_CHIPS.map((p) => <button key={p} type="button" className={cn(chip(i.price === p), 'min-h-10 px-3')} onClick={() => setItem(i.kind, { price: p })}>₹{p}</button>)}
              </div>
              {i.kind !== 'pc' && (
                <div className="mt-3 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Price is for">
                  <button type="button" role="radio" aria-checked={!i.perPerson} className={chip(!i.perPerson)} onClick={() => setItem(i.kind, { perPerson: false })}>{CONSOLE.has(i.kind) ? 'Per console' : 'Per table / unit'}</button>
                  <button type="button" role="radio" aria-checked={i.perPerson} className={chip(i.perPerson)} onClick={() => setItem(i.kind, { perPerson: true })}>Per player</button>
                </div>
              )}
            </div>
          ))}
          <Skip onClick={() => go(1)} />
        </div>
      )}

      {s === 'details' && (
        <div className="mt-2 space-y-5">
          <p className="text-body text-text-secondary">Gamers like knowing this. Tap “Not sure” if you don’t know.</p>
          {hasPc && (
            <div className="rounded-2xl border border-border bg-card p-4">
              <p className="text-body font-bold text-text-primary">PC graphics card</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {GPUS.map((g) => <button key={g} type="button" aria-pressed={item('pc')?.gpu === g} className={chip(item('pc')?.gpu === g)} onClick={() => setItem('pc', { gpu: item('pc')?.gpu === g ? null : g })}>{g}</button>)}
                <button type="button" className={chip(false)} onClick={() => setItem('pc', { gpu: null })}>Not sure</button>
              </div>
              <input aria-label="Other graphics card" className={cn(input, 'mt-3')} placeholder="Other? Type it, e.g. RX 6600"
                value={item('pc')?.gpu && !GPUS.includes(item('pc')!.gpu!) ? item('pc')!.gpu! : ''} onChange={(e) => setItem('pc', { gpu: e.target.value || null })} />
              <p className="mt-5 text-body font-bold text-text-primary">Monitor speed (Hz)</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {HZ.map((h) => <button key={h} type="button" className={chip(item('pc')?.hz === h)} onClick={() => setItem('pc', { hz: item('pc')?.hz === h ? null : h })}>{h} Hz</button>)}
                <button type="button" className={chip(false)} onClick={() => setItem('pc', { hz: null })}>Not sure</button>
              </div>
            </div>
          )}
          {have.filter((i) => CONSOLE.has(i.kind)).map((i) => (
            <div key={i.kind} className="rounded-2xl border border-border bg-card p-4">
              <p className="text-body font-bold text-text-primary">{LABEL[i.kind]}: controllers per console</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {[1, 2, 3, 4].map((n) => <button key={n} type="button" className={chip(i.controllers === n)} onClick={() => setItem(i.kind, { controllers: i.controllers === n ? null : n })}>{n}</button>)}
              </div>
            </div>
          ))}
          <Skip onClick={() => go(1)} />
        </div>
      )}

      {s === 'games' && (
        <div className="mt-2">
          <p className="text-body text-text-secondary">Tap the games people can play at your café.</p>
          {(() => {
            const list = [...(hasPc || !hasConsole ? PC_GAMES : []), ...(hasConsole || !hasPc ? CONSOLE_GAMES : [])];
            const all = Array.from(new Set([...list, ...a.games]));
            return (
              <div className="mt-4 flex flex-wrap gap-2">
                {all.map((g) => {
                  const on = a.games.includes(g);
                  return <button key={g} type="button" aria-pressed={on} className={chip(on)} onClick={() => update((x) => ({ ...x, games: on ? x.games.filter((y) => y !== g) : [...x.games, g] }))}>{on && <Check className="mr-1 inline h-4 w-4" />}{g}</button>;
                })}
              </div>
            );
          })()}
          <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); const g = customGame.trim(); if (g && !a.games.includes(g)) update((x) => ({ ...x, games: [...x.games, g] })); setCustomGame(''); }}>
            <input aria-label="Add another game" className={input} placeholder="Another game? Type it" value={customGame} onChange={(e) => setCustomGame(e.target.value)} />
            <button type="submit" className="h-12 shrink-0 rounded-xl border border-border bg-card px-4 text-body font-semibold text-text-primary">Add</button>
          </form>
          <Skip onClick={() => go(1)} />
        </div>
      )}

      {s === 'timings' && (
        <div className="mt-2 space-y-5">
          <button type="button" aria-pressed={a.open24h} className={cn(chip(a.open24h), 'w-full')} onClick={() => update((x) => ({ ...x, open24h: !x.open24h }))}>{a.open24h && <Check className="mr-1 inline h-4 w-4" />}Open 24 hours</button>
          {!a.open24h && (
            <>
              <TimePick label="Opens at" options={OPEN} value={a.openingTime} onChange={(v) => update((x) => ({ ...x, openingTime: v }))} />
              <TimePick label="Closes at" options={CLOSE} value={a.closingTime} onChange={(v) => update((x) => ({ ...x, closingTime: v }))} />
            </>
          )}
          <div>
            <p className="mb-2 text-body font-bold text-text-primary">Weekly day off</p>
            <div className="flex flex-wrap gap-2">
              {DAYS.map((d) => <button key={d} type="button" className={chip(a.weeklyOff === d)} onClick={() => update((x) => ({ ...x, weeklyOff: d }))}>{d === 'none' ? 'No day off' : d.slice(0, 3)}</button>)}
            </div>
          </div>
          <Skip onClick={() => go(1)} />
        </div>
      )}

      {s === 'photos' && (
        <div className="mt-2">
          <p className="text-body text-text-secondary">Photos get far more gamers to tap your café. Pick from your gallery. {data.photosWeHave > 0 && `We already have ${data.photosWeHave}.`}</p>
          <input ref={fileInput} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { void onFiles(e.target.files); e.target.value = ''; }} />
          <div className="mt-4 space-y-3">
            {PHOTO_SLOTS.map((p) => {
              const mine = a.photos.filter((x) => x.category === p.cat);
              return (
                <div key={p.cat} className="rounded-2xl border border-border bg-card p-3">
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1"><p className="text-body font-bold text-text-primary">{p.label}</p><p className="text-caption text-text-secondary">{p.tip}</p></div>
                    <button type="button" onClick={() => { fileFor.current = p.cat; fileInput.current?.click(); }}
                      className="inline-flex h-11 items-center gap-2 rounded-xl bg-primary px-4 text-caption font-bold text-white"><ImagePlus className="h-4 w-4" /> Add</button>
                  </div>
                  {mine.length > 0 && (
                    <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
                      {mine.map((ph) => (
                        <div key={ph.url} className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-surface">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={ph.url} alt="" className="h-full w-full object-cover" />
                          <button type="button" aria-label="Remove photo" onClick={() => update((x) => ({ ...x, photos: x.photos.filter((y) => y.url !== ph.url) }))}
                            className="absolute right-1 top-1 grid h-7 w-7 place-items-center rounded-full bg-black/60 text-white"><X className="h-4 w-4" /></button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {busyUploads > 0 && <p className="mt-3 flex items-center gap-2 text-caption text-text-secondary"><Loader2 className="h-4 w-4 animate-spin" /> Uploading {busyUploads} photo{busyUploads > 1 ? 's' : ''}…</p>}
          {sendErr && <p className="mt-3 text-caption font-semibold text-red-700" role="alert">{sendErr}</p>}
          <p className="mt-3 flex items-center gap-2 text-caption text-text-secondary"><Camera className="h-4 w-4" /> Tip: hold the phone sideways for room photos.</p>
          <Skip onClick={() => go(1)}>Skip, I’ll send photos on WhatsApp</Skip>
        </div>
      )}

      {s === 'you' && (
        <div className="mt-2 space-y-4">
          <label className="block"><span className="mb-1 block text-body font-semibold text-text-primary">Your name</span>
            <input className={input} autoComplete="name" value={a.ownerName ?? ''} placeholder="e.g. Ravi" onChange={(e) => update((x) => ({ ...x, ownerName: e.target.value || null }))} /></label>
          <label className="block"><span className="mb-1 block text-body font-semibold text-text-primary">WhatsApp number</span>
            <input className={cn(input, 'font-data')} inputMode="tel" autoComplete="tel" value={a.whatsapp ?? ''} placeholder="98765 43210" onChange={(e) => update((x) => ({ ...x, whatsapp: e.target.value || null }))} />
            {a.whatsapp && a.whatsapp.replace(/\D/g, '').replace(/^(91|0)/, '').length < 10 && <span className="mt-1 block text-caption text-amber-800">Type all 10 digits.</span>}</label>
          <label className="block"><span className="mb-1 block text-body font-semibold text-text-primary">Instagram <span className="font-normal text-text-secondary">(optional)</span></span>
            <input className={input} autoCapitalize="off" value={a.instagram ?? ''} placeholder="@yourcafe" onChange={(e) => update((x) => ({ ...x, instagram: e.target.value || null }))} /></label>
          <label className="block"><span className="mb-1 block text-body font-semibold text-text-primary">Anything else gamers should know? <span className="font-normal text-text-secondary">(optional)</span></span>
            <textarea className={cn(input, 'h-24 py-3')} value={a.notes ?? ''} placeholder="Offers, food, parking, party room…" onChange={(e) => update((x) => ({ ...x, notes: e.target.value || null }))} /></label>
        </div>
      )}

      <BottomBar>
        <button type="button" onClick={() => go(-1)} className={ghostBtn}><ChevronLeft className="h-5 w-5" /> Back</button>
        <button type="button" disabled={busyUploads > 0} onClick={() => go(1)} className={cn(primaryBtn, 'flex-1')}>{idx === flow.length - 1 ? 'Review' : 'Next'} <ChevronRight className="h-5 w-5" /></button>
      </BottomBar>
    </Shell>
  );
}

function TimePick({ label, options, value, onChange }: { label: string; options: string[]; value: string | null; onChange: (v: string | null) => void }) {
  const custom = value && !options.includes(value);
  return (
    <div>
      <p className="mb-2 text-body font-bold text-text-primary">{label}</p>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => <button key={o} type="button" className={chip(value === o)} onClick={() => onChange(value === o ? null : o)}>{fmtTime(o)}</button>)}
        <label className={cn(chip(!!custom), 'inline-flex items-center gap-2')}>
          <span>Other</span>
          <input type="time" aria-label={`${label}, other time`} className="bg-transparent text-body" value={custom ? value! : ''} onChange={(e) => onChange(e.target.value || null)} />
        </label>
      </div>
    </div>
  );
}

function Summary({ a }: { a: OwnerAnswers }) {
  const have = a.items.filter((i) => i.qty > 0);
  const rows: [string, string][] = [
    ['You have', have.length ? have.map((i) => `${i.qty} ${LABEL[i.kind]}${i.price ? ` (₹${i.price}/hr${i.perPerson ? ' per player' : ''})` : ''}`).join(', ') : '—'],
    ['Games', a.games.length ? a.games.join(', ') : '—'],
    ['Open', a.open24h ? '24 hours' : a.openingTime && a.closingTime ? `${fmtTime(a.openingTime)} – ${fmtTime(a.closingTime)}` : '—'],
    ['Day off', a.weeklyOff ? (a.weeklyOff === 'none' ? 'No day off' : a.weeklyOff) : '—'],
    ['Photos', String(a.photos.length)],
    ['WhatsApp', a.whatsapp || '—'],
  ];
  return (
    <dl className="mt-5 divide-y divide-border rounded-2xl border border-border bg-card">
      {rows.map(([k, v]) => <div key={k} className="flex gap-3 p-3"><dt className="w-24 shrink-0 text-caption text-text-secondary">{k}</dt><dd className="min-w-0 flex-1 text-body text-text-primary">{v}</dd></div>)}
    </dl>
  );
}

function Progress({ at, of, save }: { at: number; of: number; save: string }) {
  return (
    <div>
      <div className="flex items-center justify-between text-caption text-text-secondary">
        <span>Step {at} of {of}</span>
        <span aria-live="polite">{save === 'saving' ? 'Saving…' : save === 'saved' ? 'Saved' : save === 'error' ? 'Not saved: check internet' : ''}</span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-border"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${Math.round((at / of) * 100)}%` }} /></div>
    </div>
  );
}

function BottomBar({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="h-28" aria-hidden />
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-card/95 px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
        <div className="mx-auto flex max-w-lg items-center gap-2">{children}</div>
      </div>
    </>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto w-full max-w-lg px-4 pb-6 pt-6">{children}</div>;
}
