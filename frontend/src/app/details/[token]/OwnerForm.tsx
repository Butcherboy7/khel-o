'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Check, ChevronLeft, ChevronRight, CircleHelp, Gamepad2, ImagePlus, Info, Loader2, Minus, Monitor, Plus, Trash2, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { shrink } from '@/components/acquisition/PhotosForm';
import type { ApiError } from '@/lib/api/errors';
import {
  getOwnerForm, saveOwnerForm, submitOwnerForm, uploadOwnerPhoto,
  type OwnerAnswers, type OwnerFormData, type OwnerItem, type OwnerKind, type PlayerMode, type Special,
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
const DAYS = ['none', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const PHOTO_SLOTS = [
  { cat: 'exterior', label: 'Outside / name board', tip: 'So gamers can find you' },
  { cat: 'interior', label: 'Inside the café', tip: 'Seating, lights, the room' },
  { cat: 'pc', label: 'PC setups', tip: 'A row of PCs, one close-up' },
  { cat: 'playstation', label: 'Consoles', tip: 'TV + console + controllers' },
  { cat: 'other_activity', label: 'Anything else', tip: 'VR, pool, food…' },
];
// From what KHEL-O cafés really do: happy hours, weekend prices, 3 hr / full-day packages, 15-30 min games, group deals, passes.
const SPECIALS: { key: Special; label: string; eg: string }[] = [
  { key: 'happy', label: 'Happy hours', eg: 'Cheaper at quiet times, e.g. weekdays 11 AM – 4 PM' },
  { key: 'weekend', label: 'Different weekend price', eg: 'e.g. ₹20 more on Sat–Sun' },
  { key: 'packages', label: 'Packages', eg: 'e.g. 3 hours ₹500, full day ₹1,500' },
  { key: 'short', label: '15 or 30 minute games', eg: 'e.g. VR or racing for 15 min' },
  { key: 'group', label: 'Group or friends deal', eg: 'e.g. 4 friends, 2 hours ₹600' },
  { key: 'membership', label: 'Membership or monthly pass', eg: 'e.g. ₹1,500 for 20 hours, student offer' },
];
const PACK_HOURS = [2, 3, 5];
const nid = () => Math.random().toString(36).slice(2, 8);
const mode = (i: OwnerItem): PlayerMode => i.playerMode ?? (i.perPerson ? 'per_person' : 'same');
// A name that just repeats the kind ("PS5", "PlayStation 5") adds nothing.
const plain = (i: OwnerItem) => { const n = (i.name ?? '').toLowerCase().replace(/[^a-z0-9]/g, ''); return !n || n === LABEL[i.kind].toLowerCase().replace(/[^a-z0-9]/g, '') || n === i.kind.replace('_', '') || n.startsWith('playstation') && n.length <= 13; };
const nameOf = (i: OwnerItem) => (plain(i) ? LABEL[i.kind] : `${LABEL[i.kind]} · ${i.name}`);
const num = (v: string) => Number(v.replace(/\D/g, '')) || null;
const fmtTime = (t: string) => { const [h, m] = t.split(':').map(Number); const ap = h >= 12 ? 'PM' : 'AM'; const hh = h % 12 || 12; return `${hh}${m ? `:${String(m).padStart(2, '0')}` : ''} ${ap}`; };
// Six short screens. Steps with nothing to ask are skipped.
const STEPS = ['have', 'prices', 'specials', 'setup', 'photos', 'hours'] as const;
type Step = (typeof STEPS)[number];
const TITLE: Record<Step, string> = {
  have: 'What do you have?', prices: 'Price per hour', specials: 'Any special prices?', setup: 'Your setup and games',
  photos: 'Add photos', hours: 'Timings and contact',
};
// "How do I fill this?" for every screen, in the owner's words.
const HOW: Record<Step, string[]> = {
  have: ['Tap + once for every PC or console you have. Tap − if you added one too many.', 'Have pool, VR or a racing seat? Tap its name below, then set how many.', 'Leave everything else at 0.'],
  prices: ['Tap a price, or type your own in the ₹ box.', 'If you have two kinds of the same thing at different prices (sofa seats and normal seats), tap “Another type”.', 'Not sure? Leave it empty and go Next.'],
  specials: ['Only tick what you really do. Most cafés tick none or one.', 'When you tick one, a small box opens to fill that price.', 'No special prices? Tap “None of these”.'],
  setup: ['Tap your graphics card and screen speed if you know them. Gamers check this.', 'Tap every game people can play. Missing one? Type it and tap Add.', 'Don’t know? Tap “Not sure” or skip.'],
  photos: ['Tap Add and pick photos from your gallery. You can pick many at once.', 'Outside, inside and the setups help gamers trust you.', 'No photos now? Skip, and send them on WhatsApp later.'],
  hours: ['Tap a clock and set the time like an alarm.', 'Check your WhatsApp number. KHEL-O will message you here.', 'Then tap Review to see everything before you send.'],
};
// Words owners ask about.
const TIPS = {
  friends: ['If 2 friends play on one console', 'Same price: two friends share one PS5 and pay ₹100 together.\nEach pays: each friend pays ₹100, so ₹200 together.\nExtra: the 2nd friend pays a little more, e.g. +₹50.'],
  types: ['Another type', 'Use this when the same thing has two prices. For example 2 PS5s on sofas at ₹300 and 3 PS5s on bean bags at ₹200, or normal PCs and pro PCs.'],
  happy: ['Happy hours', 'A cheaper price at quiet times, for example Monday to Friday, 11 AM to 4 PM. Gamers love these and come in the afternoon.'],
  packages: ['Packages', 'One price for many hours together, for example 3 hours for ₹500 or a full day for ₹1,500. Only add what you already sell.'],
  short: ['15 or 30 minute games', 'Some things are sold for a short time, like VR or a racing seat: 15 minutes for ₹99. Leave it empty if you only sell by the hour.'],
  gpu: ['Graphics card', 'The part that makes games look smooth. It is written on the PC box or the bill, e.g. RTX 3060. Ask your PC person, or tap Not sure.'],
  hz: ['Screen speed (Hz)', 'How fast the monitor refreshes. 144 Hz or more feels smoother in Valorant and CS2. It is on the monitor box. Not sure is fine.'],
  controllers: ['Controllers', 'How many controllers you give with one console. This tells us how many friends can play together.'],
  dayoff: ['Weekly day off', 'The day your café stays closed every week. Open all 7 days? Tap “No day off”.'],
} as const;
type TipKey = keyof typeof TIPS;

// ------------------------------------------------------------------ bits
const row = 'scrollbar-hide -mx-4 flex gap-2 overflow-x-auto px-4 pb-1';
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
  const [help, setHelp] = useState<{ title: string; lines: string[] } | null>(null);
  const [tour, setTour] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef<OwnerAnswers | null>(null);
  const fileFor = useRef<string>('other');
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    getOwnerForm(token)
      .then((d) => {
        const raw = d.answers as Partial<OwnerAnswers> & Pick<OwnerAnswers, 'items'>;
        const ans = { ...raw, specials: raw.specials ?? [], happy: raw.happy ?? { days: null, from: null, to: null }, weekendDays: raw.weekendDays ?? null,
          groupDeal: raw.groupDeal ?? null, memberships: raw.memberships ?? null,
          items: raw.items.map((i) => ({ ...i, id: i.id || nid() })) } as OwnerAnswers;
        setData(d); setA(ans); latest.current = ans; if (d.submittedAt) setStep('done');
      })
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
  const ofKind = (k: OwnerKind) => items.filter((i) => i.kind === k);
  const item = (k: OwnerKind) => ofKind(k)[0];
  // Same order everywhere: all PS5 types together, then the next kind.
  const have = [...GAMING, ...EXTRA].flatMap((g) => items.filter((i) => i.kind === g.kind && i.qty > 0));
  const hasPc = have.some((i) => i.kind === 'pc');
  const hasConsole = have.some((i) => CONSOLE.has(i.kind));
  const sp = new Set(a?.specials ?? []);
  const setEntry = (id: string, patch: Partial<OwnerItem>) => update((x) => ({ ...x, items: x.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) }));
  // The first row of a kind is "the" PS5 / PC; more rows are other types at other prices.
  const setItem = (k: OwnerKind, patch: Partial<OwnerItem>) => update((x) => {
    const found = x.items.find((i) => i.kind === k);
    if (found) return { ...x, items: x.items.map((i) => (i.id === found.id ? { ...i, ...patch } : i)) };
    return { ...x, items: [...x.items, { id: nid(), kind: k, qty: 0, price: null, playerMode: 'same', ...patch }] };
  });
  const addType = (k: OwnerKind) => update((x) => ({ ...x, items: [...x.items, { id: nid(), kind: k, qty: 1, price: null, name: '', playerMode: 'same' }] }));
  const removeEntry = (id: string) => update((x) => ({ ...x, items: x.items.filter((i) => i.id !== id) }));
  const toggleSpecial = (k: Special) => update((x) => ({ ...x, specials: x.specials.includes(k) ? x.specials.filter((y) => y !== k) : [...x.specials, k] }));

  // Steps that have nothing to ask are skipped (no PCs or consoles = no details step).
  const flow = useMemo(() => STEPS.filter((s) => ((s === 'prices' || s === 'specials') ? have.length > 0 : true)), [have.length]);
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
    have.forEach((i) => {
      if (!i.price) m.push({ what: `${nameOf(i)} price`, step: 'prices' });
      if (mode(i) === 'extra' && !i.extraPlayer) m.push({ what: `${nameOf(i)}: extra player price`, step: 'prices' });
      if (i.kind === 'pc' && !i.gpu) m.push({ what: `${nameOf(i)} graphics card`, step: 'setup' });
    });
    if (sp.has('happy') && !(a.happy.days && a.happy.from && a.happy.to)) m.push({ what: 'Happy hours: days and time', step: 'specials' });
    if (sp.has('happy') && !have.some((i) => i.happyPrice != null)) m.push({ what: 'Happy hours prices', step: 'specials' });
    if (sp.has('weekend') && !have.some((i) => i.weekendPrice)) m.push({ what: 'Weekend prices', step: 'specials' });
    if (sp.has('packages') && !have.some((i) => (i.packages ?? []).some((p) => p.price))) m.push({ what: 'Package prices', step: 'specials' });
    if (sp.has('short') && !have.some((i) => i.price15 || i.price30)) m.push({ what: '15 / 30 minute prices', step: 'specials' });
    if (sp.has('group') && !a.groupDeal) m.push({ what: 'Group deal', step: 'specials' });
    if (sp.has('membership') && !a.memberships) m.push({ what: 'Membership / pass details', step: 'specials' });
    if (!(a.open24h || (a.openingTime && a.closingTime))) m.push({ what: 'Opening hours', step: 'hours' });
    if (!a.photos.length) m.push({ what: 'Photos', step: 'photos' });
    if (!a.whatsapp) m.push({ what: 'WhatsApp number', step: 'hours' });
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

  const tip = (k: TipKey) => (
    <button type="button" aria-label={`What is ${TIPS[k][0]}?`} onClick={() => setHelp({ title: TIPS[k][0], lines: TIPS[k][1].split('\n') })}
      className="-my-2 inline-grid h-10 w-10 shrink-0 place-items-center rounded-full text-text-secondary active:bg-surface"><Info className="h-[18px] w-[18px]" /></button>
  );
  const overlays = (
    <>
      {help && <Sheet title={help.title} onClose={() => setHelp(null)}>
        <ul className="space-y-3">{help.lines.map((l) => <li key={l} className="flex gap-3 text-body text-text-primary"><Check className="mt-0.5 h-5 w-5 shrink-0 text-primary" />{l}</li>)}</ul>
        <button type="button" onClick={() => { setHelp(null); setTour(0); }} className="mt-5 w-full py-2 text-center text-caption font-semibold text-primary">Show me the 4-step guide</button>
      </Sheet>}
      {tour !== null && <Tour at={tour} onAt={setTour} onClose={() => setTour(null)} />}
    </>
  );

  // The small form under each special price the owner ticked.
  const perRow = (label: string, key: 'happyPrice' | 'weekendPrice', hint: (i: OwnerItem) => string) => (
    <div className="mt-3 space-y-2">
      <p className="text-caption font-semibold text-text-secondary">{label}</p>
      {have.map((i) => (
        <div key={i.id} className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-body text-text-primary">{nameOf(i)}</span>
          <span className="text-body text-text-primary">₹</span>
          <input aria-label={`${nameOf(i)} ${label}`} inputMode="numeric" className={cn(input, 'h-11 w-24 font-data')} placeholder={hint(i)}
            value={i[key] ?? ''} onChange={(e) => setEntry(i.id, { [key]: e.target.value === '' ? null : Number(e.target.value.replace(/\D/g, '')) })} />
          <span className="text-caption text-text-secondary">/hr</span>
        </div>
      ))}
    </div>
  );
  const specialBody = (k: Special) => {
    if (!a) return null;
    if (k === 'happy') return (
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {([['weekdays', 'Mon–Fri'], ['weekends', 'Sat–Sun'], ['all', 'Every day']] as const).map(([d, t]) => (
            <button key={d} type="button" className={chip(a.happy.days === d)} onClick={() => update((x) => ({ ...x, happy: { ...x.happy, days: d } }))}>{t}</button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <ClockTime label="From" value={a.happy.from} fallback="11:00" onChange={(v) => update((x) => ({ ...x, happy: { ...x.happy, from: v } }))} />
          <ClockTime label="Till" value={a.happy.to} fallback="16:00" onChange={(v) => update((x) => ({ ...x, happy: { ...x.happy, to: v } }))} />
        </div>
        {perRow('Happy hours price', 'happyPrice', (i) => (i.price ? String(Math.round(i.price * 0.75)) : ''))}
      </div>
    );
    if (k === 'weekend') return (
      <div>
        <div className="flex flex-wrap gap-2">
          {([['sat_sun', 'Sat–Sun'], ['fri_sun', 'Fri–Sun']] as const).map(([d, t]) => (
            <button key={d} type="button" className={chip((a.weekendDays ?? 'sat_sun') === d)} onClick={() => update((x) => ({ ...x, weekendDays: d }))}>{t}</button>
          ))}
        </div>
        {perRow('Weekend price', 'weekendPrice', (i) => (i.price ? String(i.price + 20) : ''))}
      </div>
    );
    if (k === 'packages') return (
      <div className="space-y-4">
        {have.map((i) => {
          const pk = i.packages ?? [];
          const setPk = (next: typeof pk) => setEntry(i.id, { packages: next });
          const full = pk.find((p) => !PACK_HOURS.includes(p.hours));
          return (
            <div key={i.id}>
              <p className="text-body font-semibold text-text-primary">{nameOf(i)}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {PACK_HOURS.map((h) => {
                  const on = pk.some((p) => p.hours === h);
                  return <button key={h} type="button" className={chip(on)} onClick={() => setPk(on ? pk.filter((p) => p.hours !== h) : [...pk, { hours: h, price: null }])}>{h} hrs</button>;
                })}
                <button type="button" className={chip(!!full)} onClick={() => setPk(full ? pk.filter((p) => p !== full) : [...pk, { hours: 10, price: null }])}>Full day</button>
              </div>
              {[...pk].sort((x, y) => x.hours - y.hours).map((p) => (
                <div key={p.hours} className="mt-2 flex items-center gap-2">
                  {PACK_HOURS.includes(p.hours) ? <span className="w-20 text-body text-text-primary">{p.hours} hrs</span> : (
                    <span className="flex w-28 items-center gap-1 text-body text-text-primary">Full day
                      <input aria-label="Hours in a full day" inputMode="numeric" className={cn(input, 'h-10 w-12 px-1 text-center font-data')} value={p.hours}
                        onChange={(e) => setPk(pk.map((q) => (q === p ? { ...q, hours: Math.min(12, Number(e.target.value.replace(/\D/g, '')) || 0) } : q)))} />h</span>
                  )}
                  <span className="text-body text-text-primary">₹</span>
                  <input aria-label={`${nameOf(i)} ${p.hours} hours package price`} inputMode="numeric" className={cn(input, 'h-11 w-28 font-data')}
                    placeholder={i.price ? String(Math.round(i.price * p.hours * 0.85)) : ''} value={p.price ?? ''}
                    onChange={(e) => setPk(pk.map((q) => (q === p ? { ...q, price: num(e.target.value) } : q)))} />
                </div>
              ))}
            </div>
          );
        })}
      </div>
    );
    if (k === 'short') return (
      <div className="space-y-3">
        {have.map((i) => (
          <div key={i.id}>
            <p className="text-body font-semibold text-text-primary">{nameOf(i)}</p>
            <div className="mt-2 flex items-center gap-2">
              <span className="text-body text-text-secondary">15 min ₹</span>
              <input aria-label={`${nameOf(i)} 15 minutes price`} inputMode="numeric" className={cn(input, 'h-11 w-20 font-data')} value={i.price15 ?? ''} onChange={(e) => setEntry(i.id, { price15: num(e.target.value) })} />
              <span className="ml-2 text-body text-text-secondary">30 min ₹</span>
              <input aria-label={`${nameOf(i)} 30 minutes price`} inputMode="numeric" className={cn(input, 'h-11 w-20 font-data')} value={i.price30 ?? ''} onChange={(e) => setEntry(i.id, { price30: num(e.target.value) })} />
            </div>
          </div>
        ))}
        <p className="text-caption text-text-secondary">Leave empty for things you don’t sell by 15 or 30 minutes.</p>
      </div>
    );
    if (k === 'group') return <textarea aria-label="Group deal" className={cn(input, 'h-20 py-3')} placeholder="e.g. 4 friends, 2 hours on PS5: ₹600" value={a.groupDeal ?? ''} onChange={(e) => update((x) => ({ ...x, groupDeal: e.target.value || null }))} />;
    return <textarea aria-label="Membership or pass" className={cn(input, 'h-20 py-3')} placeholder="e.g. Monthly pass ₹1,500 for 20 hours. Students 10% off with ID." value={a.memberships ?? ''} onChange={(e) => update((x) => ({ ...x, memberships: e.target.value || null }))} />;
  };

  if (err) return <Shell><div className="rounded-2xl border border-border bg-card p-6 text-center"><p className="text-h3 text-text-primary">Link not working</p><p className="mt-2 text-body text-text-secondary">{err}</p></div></Shell>;
  if (!data || !a) return <Shell><div className="flex justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-primary" aria-label="Loading" /></div></Shell>;
  const busyUploads = Object.keys(uploading).length;

  // ------------------------------------------------------------------ screens
  if (step === 'intro') return (
    <Shell>
      <h1 className="font-heading text-[28px] font-bold leading-tight text-text-primary">Hi {data.cafe.name}!</h1>
      <p className="mt-3 text-body text-text-secondary">Tell gamers in {data.cafe.city} what you have, so they can find and book you on KHEL-O.</p>
      <ul className="mt-6 space-y-3 text-body text-text-primary">
        {['Takes 3–4 minutes. Mostly taps.', 'Skip anything you don’t know.', 'It saves by itself. Close and come back any time.', 'We check everything with you before it goes live.'].map((t) => (
          <li key={t} className="flex gap-3"><Check className="mt-0.5 h-5 w-5 shrink-0 text-primary" />{t}</li>
        ))}
      </ul>
      <button type="button" onClick={() => setTour(0)} className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-card px-4 text-body font-semibold text-text-primary">
        <CircleHelp className="h-5 w-5 text-primary" /> Show me how (20 seconds)
      </button>
      <BottomBar><button type="button" onClick={() => go(1)} className={cn(primaryBtn, 'w-full')}>Start <ChevronRight className="h-5 w-5" /></button></BottomBar>
      {overlays}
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
          {/WhatsApp|Instagram/.test(sendErr) && <button type="button" onClick={() => { setSendErr(''); setStep('hours'); }} className="h-10 shrink-0 rounded-full bg-red-50 px-4 text-red-800">Fix it</button>}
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
      <div className="mt-4 flex items-start justify-between gap-3">
        <h1 className="font-heading text-[26px] font-bold leading-tight text-text-primary [text-wrap:balance]">{TITLE[s]}</h1>
        <button type="button" onClick={() => setHelp({ title: `How to fill: ${TITLE[s]}`, lines: HOW[s] })}
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-caption font-semibold text-text-primary"><CircleHelp className="h-4 w-4 text-primary" /> Help</button>
      </div>

      {s === 'have' && (
        <div className="mt-2">
          <p className="text-body text-text-secondary">Tap + for each thing you have. Leave the rest at 0.</p>
          <div className="mt-4 space-y-2">
            {GAMING.map((g) => {
              const q = item(g.kind)?.qty ?? 0;
              return (
                <div key={g.kind} className={cn('flex items-center gap-3 rounded-2xl border p-3', q ? 'border-primary bg-primary/5' : 'border-border bg-card')}>
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-surface text-text-primary">{g.kind === 'pc' ? <Monitor className="h-5 w-5" /> : <Gamepad2 className="h-5 w-5" />}</span>
                  <div className="min-w-0 flex-1"><p className="text-body font-bold text-text-primary">{g.label}</p>{ofKind(g.kind).length > 1
                    ? <p className="truncate text-caption font-semibold text-primary">+{ofKind(g.kind).slice(1).reduce((n, i) => n + i.qty, 0)} more of other types</p>
                    : g.hint && <p className="truncate text-caption text-text-secondary">{g.hint}</p>}</div>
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
          {(['pc', 'ps5', 'ps4', 'xbox', 'switch', 'other_console', 'vr', 'racing', 'snooker', 'pool', 'foosball', 'air_hockey', 'table_tennis', 'carrom'] as OwnerKind[])
            .filter((k) => ofKind(k).some((i) => i.qty > 0)).map((k) => {
              const rows = ofKind(k);
              const many = rows.length > 1;
              return (
                <div key={k} className="space-y-2">
                  {rows.map((i, n) => (
                    <div key={i.id} className="rounded-2xl border border-border bg-card p-4">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-body font-bold text-text-primary">{LABEL[k]} {!many && <span className="font-normal text-text-secondary">· {i.qty}</span>}</p>
                        {n > 0 && <button type="button" aria-label="Remove this type" onClick={() => removeEntry(i.id)} className="grid h-10 w-10 place-items-center rounded-full text-text-secondary active:bg-surface"><Trash2 className="h-5 w-5" /></button>}
                      </div>
                      {many && (
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <input aria-label={`Name for this type of ${LABEL[k]}`} className={cn(input, 'min-w-0 flex-1')} value={i.name ?? ''}
                            placeholder={k === 'pc' ? 'e.g. Pro PCs, Normal PCs' : CONSOLE.has(k) ? 'e.g. Sofa seats, Bean bags, Private room' : 'e.g. Big table'}
                            onChange={(e) => setEntry(i.id, { name: e.target.value })} />
                          <Stepper value={i.qty} label={`${LABEL[k]} of this type`} onChange={(q) => setEntry(i.id, { qty: q })} />
                        </div>
                      )}
                      <PriceInput label={`${nameOf(i)} price per hour`} value={i.price} onChange={(v) => setEntry(i.id, { price: v })} />
                      {CONSOLE.has(k) && (
                        <div className="mt-4">
                          <p className="flex items-center gap-1 text-body font-semibold text-text-primary">If 2 friends play on one {LABEL[k]}? {tip('friends')}</p>
                          <div className="mt-2 grid gap-2" role="radiogroup" aria-label="Price when friends share">
                            {([['same', 'Same price, they share it'], ['per_person', 'Each player pays this price'], ['extra', 'Extra for the 2nd player']] as [PlayerMode, string][]).map(([m, t]) => (
                              <button key={m} type="button" role="radio" aria-checked={mode(i) === m} className={cn(chip(mode(i) === m), 'w-full text-left')} onClick={() => setEntry(i.id, { playerMode: m, perPerson: m === 'per_person' })}>{t}</button>
                            ))}
                          </div>
                          {mode(i) === 'extra' && (
                            <div className="mt-3 flex items-center gap-2">
                              <span className="text-body text-text-primary">2nd player pays +₹</span>
                              <input aria-label="Extra for the second player per hour" inputMode="numeric" className={cn(input, 'w-24 font-data')} placeholder="50"
                                value={i.extraPlayer ?? ''} onChange={(e) => setEntry(i.id, { extraPlayer: num(e.target.value) })} />
                              <span className="text-body text-text-secondary">/hr</span>
                            </div>
                          )}
                        </div>
                      )}
                      {!CONSOLE.has(k) && k !== 'pc' && (
                        <div className="mt-3 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Price is for">
                          <button type="button" role="radio" aria-checked={mode(i) !== 'per_person'} className={chip(mode(i) !== 'per_person')} onClick={() => setEntry(i.id, { playerMode: 'same', perPerson: false })}>Per table / unit</button>
                          <button type="button" role="radio" aria-checked={mode(i) === 'per_person'} className={chip(mode(i) === 'per_person')} onClick={() => setEntry(i.id, { playerMode: 'per_person', perPerson: true })}>Per player</button>
                        </div>
                      )}
                    </div>
                  ))}
                  {rows.length < 4 && (
                    <button type="button" onClick={() => addType(k)} className="flex w-full items-center gap-2 rounded-2xl border border-dashed border-border px-4 py-3 text-left text-caption font-semibold text-primary">
                      <Plus className="h-4 w-4 shrink-0" /> Another type of {LABEL[k]} at a different price? <span className="font-normal text-text-secondary">{k === 'pc' ? 'e.g. Pro PCs' : 'e.g. sofa seats, private room'}</span>
                    </button>
                  )}
                </div>
              );
            })}
          <Skip onClick={() => go(1)} />
        </div>
      )}

      {s === 'specials' && (
        <div className="mt-2">
          <p className="text-body text-text-secondary">Tap any you have. We’ll only ask about those. Most cafés have none or one.</p>
          <div className="mt-4 space-y-2">
            {SPECIALS.map((x) => {
              const on = sp.has(x.key);
              return (
                <div key={x.key} className={cn('rounded-2xl border', on ? 'border-primary bg-primary/5' : 'border-border bg-card')}>
                  <div className="flex items-center pr-2">
                  <button type="button" aria-pressed={on} onClick={() => toggleSpecial(x.key)} className="flex min-w-0 flex-1 items-center gap-3 p-4 text-left">
                    <span className={cn('grid h-6 w-6 shrink-0 place-items-center rounded-md border-2', on ? 'border-primary bg-primary text-white' : 'border-border')}>{on && <Check className="h-4 w-4" />}</span>
                    <span className="min-w-0 flex-1"><span className="block text-body font-bold text-text-primary">{x.label}</span><span className="block text-caption text-text-secondary">{x.eg}</span></span>
                  </button>
                  {(x.key === 'happy' || x.key === 'packages' || x.key === 'short') && tip(x.key)}
                  </div>
                  {on && <div className="border-t border-primary/20 px-4 pb-4 pt-3">{specialBody(x.key)}</div>}
                </div>
              );
            })}
          </div>
          <button type="button" onClick={() => { update((x) => ({ ...x, specials: [] })); go(1); }} className={cn(chip(false), 'mt-4 w-full')}>None of these</button>
        </div>
      )}

      {s === 'setup' && (
        <div className="mt-2 space-y-5">
          {have.filter((i) => i.kind === 'pc').map((i) => (
            <div key={i.id} className="rounded-2xl border border-border bg-card p-4">
              <p className="flex items-center gap-1 text-body font-bold text-text-primary">{nameOf(i)}: graphics card {tip('gpu')}</p>
              <div className={cn(row, 'mt-2')}>
                {GPUS.map((g) => <button key={g} type="button" aria-pressed={i.gpu === g} className={cn(chip(i.gpu === g), 'shrink-0')} onClick={() => setEntry(i.id, { gpu: i.gpu === g ? null : g })}>{g}</button>)}
                <button type="button" className={cn(chip(false), 'shrink-0')} onClick={() => setEntry(i.id, { gpu: null })}>Not sure</button>
              </div>
              <input aria-label="Other graphics card" className={cn(input, 'mt-3')} placeholder="Other? Type it, e.g. RX 6600"
                value={i.gpu && !GPUS.includes(i.gpu) ? i.gpu : ''} onChange={(e) => setEntry(i.id, { gpu: e.target.value || null })} />
              <p className="mt-4 flex items-center gap-1 text-body font-bold text-text-primary">Screen speed (Hz) {tip('hz')}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {HZ.map((h) => <button key={h} type="button" className={chip(i.hz === h)} onClick={() => setEntry(i.id, { hz: i.hz === h ? null : h })}>{h} Hz</button>)}
                <button type="button" className={chip(false)} onClick={() => setEntry(i.id, { hz: null })}>Not sure</button>
              </div>
            </div>
          ))}
          {have.filter((i) => CONSOLE.has(i.kind)).map((i) => (
            <div key={i.id} className="rounded-2xl border border-border bg-card p-4">
              <p className="flex items-center gap-1 text-body font-bold text-text-primary">{nameOf(i)}: controllers per console {tip('controllers')}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {[1, 2, 3, 4].map((n) => <button key={n} type="button" className={chip(i.controllers === n)} onClick={() => setEntry(i.id, { controllers: i.controllers === n ? null : n })}>{n}</button>)}
              </div>
            </div>
          ))}
          <div>
          <p className="text-body font-bold text-text-primary">Games people can play</p>
          {(() => {
            const list = [...(hasPc || !hasConsole ? PC_GAMES : []), ...(hasConsole || !hasPc ? CONSOLE_GAMES : [])];
            const all = Array.from(new Set([...list, ...a.games]));
            return (
              <div className="mt-3 flex flex-wrap gap-2">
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

      {s === 'hours' && (
        <div className="mt-3 space-y-5">
          <div>
            <div className="grid grid-cols-2 gap-2">
              <ClockTime label="Opens" value={a.openingTime} fallback="11:00" disabled={a.open24h} onChange={(v) => update((x) => ({ ...x, openingTime: v, open24h: false }))} />
              <ClockTime label="Closes" value={a.closingTime} fallback="23:00" disabled={a.open24h} onChange={(v) => update((x) => ({ ...x, closingTime: v, open24h: false }))} />
            </div>
            <label className="mt-2 flex min-h-11 items-center gap-3 text-body text-text-primary">
              <input type="checkbox" className="h-5 w-5 accent-[var(--color-primary,#d9442f)]" checked={a.open24h} onChange={(e) => update((x) => ({ ...x, open24h: e.target.checked }))} /> Open 24 hours
            </label>
          </div>
          <div>
            <p className="flex items-center gap-1 text-body font-bold text-text-primary">Weekly day off {tip('dayoff')}</p>
            <div className={cn(row, 'mt-1')}>
              {DAYS.map((d) => <button key={d} type="button" className={cn(chip(a.weeklyOff === d), 'shrink-0')} onClick={() => update((x) => ({ ...x, weeklyOff: d }))}>{d === 'none' ? 'No day off' : d.slice(0, 3)}</button>)}
            </div>
          </div>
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
      {overlays}
    </Shell>
  );
}

function PriceInput({ label, value, onChange }: { label: string; value: number | null; onChange: (v: number | null) => void }) {
  return (
    <>
      <div className="mt-3 flex items-center gap-2">
        <span className="text-h3 font-bold text-text-primary">₹</span>
        <input aria-label={label} inputMode="numeric" className={cn(input, 'w-32 font-data text-h3')} placeholder="0"
          value={value ?? ''} onChange={(e) => onChange(num(e.target.value))} />
        <span className="text-body text-text-secondary">per hour</span>
      </div>
      <div className={cn(row, 'mt-3')} aria-label="Quick prices">
        {PRICE_CHIPS.map((p) => <button key={p} type="button" className={cn(chip(value === p), 'min-h-10 shrink-0 px-3')} onClick={() => onChange(p)}>₹{p}</button>)}
      </div>
    </>
  );
}

/** The phone's own clock (the one people set alarms with), shown as a clock face + the time in big type. */
function ClockTime({ label, value, fallback, onChange, disabled }: { label: string; value: string | null; fallback: string; onChange: (v: string | null) => void; disabled?: boolean }) {
  const [h, m] = (value ?? '12:00').split(':').map(Number);
  const hand = (deg: number, len: number) => ({ x2: 20 + len * Math.sin((deg * Math.PI) / 180), y2: 20 - len * Math.cos((deg * Math.PI) / 180) });
  return (
    <div className={cn('relative rounded-2xl border bg-card focus-within:ring-2 focus-within:ring-primary/40', value && !disabled ? 'border-primary' : 'border-border', disabled && 'opacity-40')}>
      <div className="flex w-full items-center gap-3 p-3" aria-hidden>
        <svg viewBox="0 0 40 40" className="h-11 w-11 shrink-0">
          <circle cx="20" cy="20" r="18" className="fill-surface stroke-border" strokeWidth="2" />
          {[0, 90, 180, 270].map((d) => { const t = hand(d, 15); const t2 = hand(d, 17); return <line key={d} x1={t.x2} y1={t.y2} x2={t2.x2} y2={t2.y2} className="stroke-text-secondary" strokeWidth="2" strokeLinecap="round" />; })}
          <line x1="20" y1="20" {...hand(((h % 12) + m / 60) * 30, 9)} className="stroke-text-primary" strokeWidth="3" strokeLinecap="round" />
          <line x1="20" y1="20" {...hand(m * 6, 13)} className={value ? 'stroke-primary' : 'stroke-text-secondary'} strokeWidth="2" strokeLinecap="round" />
          <circle cx="20" cy="20" r="2" className="fill-text-primary" />
        </svg>
        <span className="min-w-0">
          <span className="block text-caption text-text-secondary">{label}</span>
          <span className={cn('block font-data text-h3 font-bold', value ? 'text-text-primary' : 'text-text-secondary')}>{value ? fmtTime(value) : 'Tap to set'}</span>
        </span>
      </div>
      {/* The real time input covers the whole tile, so a tap always opens the phone's own clock (Android dial, iPhone wheel),
          even where showPicker() isn't supported. */}
      <input type="time" aria-label={`${label} time`} disabled={disabled} value={value ?? ''}
        className="absolute inset-0 h-full w-full cursor-pointer appearance-none rounded-2xl text-base opacity-0 disabled:cursor-not-allowed"
        onPointerDown={(e) => { if (!e.currentTarget.value) e.currentTarget.value = fallback; }}
        onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* the tap already opened it */ } }}
        onChange={(e) => onChange(e.target.value || null)}
        onBlur={(e) => { if (e.target.value && e.target.value !== value) onChange(e.target.value); }} />
    </div>
  );
}

/** A bottom sheet: how phone apps show help. */
function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/40" onClick={onClose} role="presentation">
      <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}
        className="mx-auto w-full max-w-lg animate-fade-in-up rounded-t-3xl bg-card px-5 pb-[max(20px,env(safe-area-inset-bottom))] pt-3 shadow-overlay">
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-border" aria-hidden />
        <div className="flex items-start justify-between gap-3">
          <p className="font-heading text-h3 font-bold text-text-primary">{title}</p>
          <button type="button" aria-label="Close" onClick={onClose} className="-mr-2 -mt-1 grid h-11 w-11 shrink-0 place-items-center rounded-full text-text-secondary active:bg-surface"><X className="h-5 w-5" /></button>
        </div>
        <div className="mt-3">{children}</div>
        <button type="button" onClick={onClose} className={cn(primaryBtn, 'mt-4 w-full')}>Got it</button>
      </div>
    </div>
  );
}

/** "Show me how": 4 cards, each showing the real control it talks about. */
function Tour({ at, onAt, onClose }: { at: number; onAt: (n: number) => void; onClose: () => void }) {
  const cards: { title: string; body: string; demo: React.ReactNode }[] = [
    { title: 'Tap + for what you have', body: 'One tap for each PC or console. Tap − if you added one too many.',
      demo: <div className="flex items-center gap-2"><span className="grid h-11 w-11 place-items-center rounded-full border border-border"><Minus className="h-5 w-5" /></span><span className="grid h-11 w-14 place-items-center rounded-xl border border-border font-data text-h3">3</span><span className="grid h-11 w-11 animate-guide-ring place-items-center rounded-full bg-primary text-white"><Plus className="h-5 w-5" /></span></div> },
    { title: 'Tap a price', body: 'Or type your own. Swipe the row to see more prices.',
      demo: <div className="flex gap-2">{[80, 100, 120].map((p) => <span key={p} className={chip(p === 100)}>₹{p}</span>)}</div> },
    { title: 'Set times like an alarm', body: 'Tap the clock. Your phone’s own clock opens.',
      demo: <div className="pointer-events-none w-44"><ClockTime label="Opens" value="11:00" fallback="11:00" onChange={() => undefined} /></div> },
    { title: 'Skip anything. It saves itself.', body: 'Don’t know something? Go Next. Tap ⓘ or Help on any screen if a word is confusing. You can close and come back.',
      demo: <div className="flex items-center gap-2 text-caption text-text-secondary"><Check className="h-5 w-5 text-primary" /> Saved</div> },
  ];
  const c = cards[at];
  const last = at === cards.length - 1;
  return (
    <Sheet title={`${at + 1} of ${cards.length}: ${c.title}`} onClose={onClose}>
      <div className="grid min-h-24 place-items-center rounded-2xl bg-surface p-4" aria-hidden>{c.demo}</div>
      <p className="mt-3 text-body text-text-primary">{c.body}</p>
      <div className="mt-3 flex items-center justify-between">
        <div className="flex gap-1.5" aria-hidden>{cards.map((_, i) => <span key={i} className={cn('h-2 rounded-full transition-all', i === at ? 'w-6 bg-primary' : 'w-2 bg-border')} />)}</div>
        {!last && <button type="button" onClick={() => onAt(at + 1)} className="inline-flex h-11 items-center gap-1 rounded-full px-4 text-body font-semibold text-primary">Next tip <ChevronRight className="h-4 w-4" /></button>}
      </div>
    </Sheet>
  );
}

function Summary({ a }: { a: OwnerAnswers }) {
  const have = a.items.filter((i) => i.qty > 0);
  const sp = new Set(a.specials ?? []);
  const line = (i: OwnerItem) => `${i.qty} ${nameOf(i)}${i.price ? ` (₹${i.price}/hr${mode(i) === 'per_person' ? ' per player' : mode(i) === 'extra' && i.extraPlayer ? `, 2nd player +₹${i.extraPlayer}` : ''})` : ''}`;
  const specials = SPECIALS.filter((x) => sp.has(x.key)).map((x) => x.label);
  const rows: [string, string][] = [
    ['You have', have.length ? have.map(line).join(', ') : '—'],
    ['Special prices', specials.length ? specials.join(', ') : 'None'],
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
