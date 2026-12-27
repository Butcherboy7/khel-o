'use client';

import { ConfirmOwner } from '@/components/admin/ConfirmOwner';
import { OwnerStrip } from '@/components/acquisition/OwnerStrip';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { DeleteCafe } from '@/components/admin/CafeEditSheet';
import { use, useRef, useState } from 'react';
import { ArrowLeft, MessageCircle } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getDiff, getHistory, getJoining, getWorkspace, giveDashboard, publishCafe, rejectCafe, requestChanges } from '@/lib/api/acquisition';
import type { LogEntry } from '@/lib/api/acquisition';
import { setCafeLive } from '@/lib/api/admin';
import { ApiError } from '@/lib/api/errors';
import { ago } from '@/lib/acquisition/words';
import { around, inOrder } from '@/lib/acquisition/joinOrder';
import { StepBar } from '@/components/admin/StepBar';
import { PhoneFold, Skeleton, StageBadge, btnPrimary, btnSoft, inputCls, useToast } from '@/components/acquisition/bits';
import { cn } from '@/lib/cn';

const UNIT: Record<string, string> = { per_setup_hour: 'per setup per hour', per_person_hour: 'per person per hour', per_hour: 'per hour', per_session: 'per session', per_game: 'per game', per_person_session: 'per person per session' };
const phoneDigits = (raw?: string | null) => { const d = (raw || '').replace(/\D/g, ''); return d.length === 10 ? `91${d}` : d; };
/** A blank answer is left out: what is missing is listed once, at the top. */
const Row = ({ k, v }: { k: string; v?: string | number | null }) => (v || v === 0 ? <div className="flex gap-3 text-body"><dt className="w-32 flex-shrink-0 text-text-secondary">{k}</dt><dd className="min-w-0 break-words">{v}</dd></div> : null);

const SPEC_LABEL: Record<string, string> = { gpu: 'GPU', cpu: 'CPU', ram: 'RAM', storage: 'Storage', monitor: 'Monitor', model: 'Model' };
const EXTRAS: [string, string][] = [['weekend', 'Weekend'], ['peak', 'Peak hours'], ['offPeak', 'Off-peak'], ['memberships', 'Memberships'], ['dayPass', 'Day pass'], ['groupOffers', 'Group offers']];
const CONFIRM_LABEL: Record<string, string> = { inventory: 'Setups and how many', pricing: 'Prices', hours: 'Opening hours', photos: 'Use of photos' };
const RESEARCH: [string, string][] = [['mapsChecked', 'Google Maps'], ['instagramChecked', 'Instagram'], ['hoursFound', 'Opening hours'], ['photosSeen', 'Photos']];
const TASK_LABEL: Record<string, string> = { callback: 'Call back', promised_info: 'Owner promised info', awaiting_photos: 'Waiting for photos', instagram_reply: 'Instagram reply', awaiting_review: 'Waiting for your review', fix_changes: 'Fix your changes', other: 'Other' };
const when = (iso?: unknown) => { if (typeof iso !== 'string') return ''; const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }); };
const priceText = (pr: { amount: number | null; unit: string | null; sessionMinutes?: number | null }) => pr.amount != null ? `₹${pr.amount} ${pr.unit ? UNIT[pr.unit] : ''}${pr.sessionMinutes ? ` (${pr.sessionMinutes} min)` : ''}` : 'No price';
function metaText(h: LogEntry): string {
  const m = h.meta || {};
  const bits: string[] = [];
  if (m.callbackAt) bits.push(`call back ${when(m.callbackAt)}`);
  if (m.preferredTime) bits.push(`best time ${String(m.preferredTime)}`);
  if (m.interest) bits.push(m.interest === 'maybe' ? 'neutral' : String(m.interest).replace(/_/g, ' '));
  if (m.reason) bits.push(`reason: ${String(m.reason)}`);
  if (m.retryInDays) bits.push(`try again in ${String(m.retryInDays)} days`);
  if (m.ownerName) bits.push(`owner ${String(m.ownerName)}`);
  return bits.join(' · ');
}

const REVIEW_WORDS: Record<string, string> = { none: 'not checked yet', submitted: 'waiting for you', changes_requested: 'you asked for changes', approved: 'approved', published: 'published', rejected: 'not published' };
const DIFF_WORDS: Record<string, string> = { add: 'New', change: 'Changes', remove: 'Goes away', note: 'Note for us' };

const FIELDS = [['inventory', 'Setups'], ['pricing', 'Prices'], ['photos', 'Photos'], ['profile', 'Café details'], ['contact', 'Contact'], ['general', 'Something else']] as const;

/** 15 and 30 minute prices the owner gave. */
function ShortPrices({ of }: { of?: Record<string, number> | null }) {
  const rows = Object.entries(of ?? {}).filter(([, v]) => v);
  return rows.length ? <p className="text-caption text-text-secondary">Short: {rows.map(([m, v]) => `${m} min ₹${v}`).join(' · ')}</p> : null;
}

export default function ReviewCafe({ params }: { params: Promise<{ cafeId: string }> }) {
  const { cafeId } = use(params);
  const qc = useQueryClient();
  const router = useRouter();
  const { toast, node } = useToast();
  const ws = useQuery({ queryKey: ['acq', 'ws', cafeId], queryFn: () => getWorkspace(cafeId), staleTime: 0 });
  const diff = useQuery({ queryKey: ['acq', 'diff', cafeId], queryFn: () => getDiff(cafeId), staleTime: 0 });
  const join = useQuery({ queryKey: ['acq', 'joining'], queryFn: getJoining, staleTime: 15_000 });
  // Where they were in the list when they opened this café, so Next still means the next one after they approve it.
  const route = useRef<string[]>([]);
  if (join.data && !route.current.length) route.current = inOrder(join.data.cards).map((c) => c.id);
  const hist = useQuery({ queryKey: ['acq', 'hist', cafeId], queryFn: () => getHistory(cafeId), staleTime: 0 });
  const [excluded, setExcluded] = useState<string[]>([]);
  const [notes, setNotes] = useState<{ field: string; message: string }[]>([]);
  const [draft, setDraft] = useState({ field: 'inventory', message: '' });
  const sentIn = !!ws.data && (['submitted', 'approved'].includes(ws.data.record.reviewState) || !!ws.data.owner?.submittedAt);
  const [reject, setReject] = useState<null | { reason: string; not: boolean }>(null);
  const done = () => { qc.invalidateQueries({ queryKey: ['acq'] }); };
  const pub = useMutation({ mutationFn: (email: string | null) => publishCafe(cafeId, diff.data!.draftVersion, excluded, email ? { handOver: true, ownerEmail: email } : { handOver: false }), onSuccess: (r) => { toast(`Published: ${r.published.sections.join(', ') || 'no changes'}`); setConfirm(null); done(); },
    // The owner may have sent something new while this page was open: load it before the next try.
    onError: (e: ApiError) => { toast(e.message, 'bad'); setConfirm(null); done(); } });
  const give = useMutation({ mutationFn: (email: string) => giveDashboard(cafeId, email), onSuccess: (r) => { toast(`${r.ownerEmail} has the café dashboard now`); setConfirm(null); done(); }, onError: (e: ApiError) => { toast(e.message, 'bad'); setConfirm(null); done(); } });
  const [confirm, setConfirm] = useState<null | 'publish' | 'give'>(null);
  const rc = useMutation({ mutationFn: () => requestChanges(cafeId, draft.message.trim() ? [...notes, draft] : notes), onSuccess: () => { toast('Sent. They will see what to fix'); setNotes([]); setDraft({ ...draft, message: '' }); done(); }, onError: (e: ApiError) => toast(e.message, 'bad') });
  const rj = useMutation({ mutationFn: () => rejectCafe(cafeId, reject!.reason, reject!.not), onSuccess: () => { toast(sentIn ? 'Marked not published' : 'Taken off the list'); setReject(null); done(); }, onError: (e: ApiError) => toast(e.message, 'bad') });

  const live = useMutation({ mutationFn: (on: boolean) => setCafeLive(cafeId, on), onSuccess: (r) => { toast(r.live ? 'Live: players can book this café now' : 'Back to Booking soon'); done(); }, onError: (e: ApiError) => toast(e.message, 'bad') });

  if (!ws.data || !diff.data) return <div className="space-y-3"><Skeleton className="h-10 w-72" /><Skeleton className="h-64" /></div>;
  const w = ws.data;
  const state = w.record.reviewState;
  const photos = w.effective.photos;
  const canAct = state === 'submitted' || state === 'approved';
  // The owner has sent the form but nobody moved it to review yet: the founder can still ask for changes, or take it to review.
  const waiting = !canAct && ['none', 'changes_requested'].includes(state) && !!w.owner?.submittedAt;
  // A café we said no to can be reopened by asking for what would change our mind.
  const canAsk = canAct || waiting || (state === 'rejected' && !!w.owner?.submittedAt);
  const logins = [w.owner?.claimantEmail, ...(w.owner?.otherSubmitters ?? [])].filter((x): x is string => !!x);
  const canGive = state === 'published' && !w.owner?.handedOverAt && logins.length > 0;
  const menus = photos.filter((p) => p.category === 'price_menu');
  const eff = w.effective;
  const prof = eff.profile;
  const owner = w.internal;
  const isLive = !w.cafe.isLeadListing;
  const onSite = isLive || w.cafe.isActive;
  // A café that shut down or was added by mistake: nothing was ever sent in, so there is nothing to review. It just leaves the call list.
  const canDrop = !isLive && !sentIn && ['none', 'changes_requested'].includes(state) && !w.owner?.handedOverAt;
  const card = join.data?.cards.find((c) => c.cafeId === cafeId);
  const step = join.data ? around(join.data.cards, route.current, card?.id ?? cafeId) : null;
  const mustHave = card && (canAct || waiting) && !card.canPublish ? card.must : [];
  const missing = card ? [...card.must, ...card.nice] : [];
  const area = prof.area || w.cafe.area || w.cafe.city;
  const ownerFirst = (owner.ownerName || '').split(' ')[0] || 'there';
  const extras = eff.pricingExtras || {};
  const confirmed = eff.ownerConfirmed?.what ?? [];
  const research = w.record.research as Record<string, unknown>;
  const history = hist.data?.items ?? w.history;
  const waPhone = phoneDigits(owner.ownerPhone || prof.whatsapp || prof.phone);
  const honest = `To be honest with you, we cannot guarantee you customers or a number of bookings. What we do promise is that we will show ${w.cafe.name} to people who search for gaming cafés near ${area}.`;
  const waText = isLive
    ? `Hi ${ownerFirst}, this is Abdullah from KHEL-O. ${w.cafe.name} is now live on KHEL-O and players can book it. ${honest} If anything in your listing looks wrong, tell me here and I will fix it right away.`
    : `Hi ${ownerFirst}, this is Abdullah from KHEL-O. Thank you for sharing the details of ${w.cafe.name}, your café is now listed on KHEL-O as "Booking soon". ${honest} If you would like to start taking bookings, reply here and we will set it up together. Any question, ask me anything.`;
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        <Link href={`/admin/joining${card ? `#${card.id}` : ''}`} aria-label="Back to Cafés joining" className={cn(btnSoft, 'flex-none px-3')}><ArrowLeft className="h-5 w-5" aria-hidden /><span className="hidden sm:inline">Cafés joining</span></Link>
        {step && (card || step.next) && <StepBar className="flex-1" title={step.title} place={step.place} prev={step.prev} next={step.next} onGo={(id) => { const to = join.data!.cards.find((c) => c.id === id)!; router.push(to.kind === 'form' ? to.href : `/admin/joining#${id}`); }} />}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="w-full text-h2 sm:w-auto sm:flex-1 sm:text-h1">{w.cafe.name}</h1>
        <StageBadge stage={w.record.stage} label={w.record.stageLabel} />
        <Link className={btnSoft} href={`/intern/cafes/${cafeId}`}>Edit details</Link>
        <DeleteCafe cafeId={cafeId} name={w.cafe.name} onDeleted={() => { done(); router.push('/admin/joining'); }} />
      </div>
      <p className="text-body text-text-secondary">{[w.cafe.area, w.cafe.city].filter(Boolean).join(', ')} · Intern: {w.record.assignedToName || 'none yet'} · Status: <b>{waiting ? 'waiting for you' : REVIEW_WORDS[state] ?? state}</b></p>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:gap-6">
        <div className="contents lg:block lg:space-y-5">
          <section className="-order-2 rounded-2xl border border-border bg-card p-4" aria-label="Before you approve" data-testid="before-approve">
            <h2 className="text-h3">{isLive ? 'This café is live' : canAct || waiting ? 'Is it ready for players?' : 'Where this café stands'}</h2>
            <p className="mt-1 text-body text-text-primary">{prof.name || w.cafe.name} has {eff.setups.length + eff.activities.length} kind{eff.setups.length + eff.activities.length === 1 ? '' : 's'} of setup and {photos.filter((p) => p.category !== 'price_menu').length} photos.</p>
            {(canAct || waiting) && <p className="text-body text-text-secondary">Publishing shows these details to players as “Booking soon”. They can’t book until you also tap Go live.</p>}
            {(canAct || waiting) && card && (missing.length === 0 ? <p className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-body font-semibold text-emerald-900">Nothing is missing.</p> : (
              <div className="mt-3 rounded-xl bg-amber-50 px-3 py-2">
                <p className="text-caption font-semibold text-amber-900">Missing. Tap one to add it to your message to the owner</p>
                <ul>{missing.map((m) => { const on = notes.some((n) => n.message === `Please add: ${m}`); return (
                  <li key={m} className="flex min-h-11 items-center gap-2 text-body text-text-primary"><span className="min-w-0 flex-1">{m}{card.must.includes(m) && !card.canPublish && <span className="ml-2 rounded-full bg-error/10 px-2 py-0.5 text-[11px] font-bold text-error">Must have</span>}</span>
                    <button type="button" aria-pressed={on} onClick={() => setNotes(on ? notes.filter((n) => n.message !== `Please add: ${m}`) : [...notes, { field: 'general', message: `Please add: ${m}` }])} className="min-h-10 flex-none px-2 text-caption font-bold text-primary-dark underline">{on ? 'Added' : 'Ask for this'}</button></li>); })}</ul>
              </div>
            ))}
            {(canAct || waiting) && <a href="#decide" className={cn(btnPrimary, 'mt-3 w-full lg:hidden')}>{notes.length ? `Send ${notes.length} to the owner` : 'Approve or ask'}</a>}
            <details className="mt-3 border-t border-border pt-2">
              <summary className="min-h-10 cursor-pointer py-2 text-caption font-semibold text-text-primary">See every change ({diff.data.diff.length})</summary>
              {diff.data.diff.length === 0 ? <p className="text-body text-text-secondary">No changes. The page on KHEL-O already matches.</p> : (
                <ul className="space-y-1.5" data-testid="diff">{diff.data.diff.map((l, i) => (
                  <li key={i} className="flex gap-2 text-body"><span className={cn('w-20 flex-shrink-0 text-caption font-semibold leading-6', l.kind === 'add' ? 'text-success' : l.kind === 'remove' ? 'text-error' : 'text-text-secondary')}>{DIFF_WORDS[l.kind] ?? l.kind}</span><span className="min-w-0 break-words">{l.text}</span></li>
                ))}</ul>
              )}
            </details>
          </section>
          <PhoneFold title="Owner and sales">
            <dl className="space-y-1.5">
              <Row k="Owner" v={owner.ownerName} /><Row k="Owner phone" v={owner.ownerPhone} /><Row k="Café phone" v={prof.phone} />
              <Row k="Other phone" v={prof.altPhone} /><Row k="WhatsApp" v={prof.whatsapp} /><Row k="Café email" v={prof.email} />
              <Row k="Instagram" v={(prof.instagram || owner.instagram) ? `@${prof.instagram || owner.instagram}${owner.followers ? ` · ${owner.followers} followers` : ''}` : null} />
              <Row k="Website" v={prof.website || owner.website} /><Row k="Owner email" v={w.record.research.onboarding?.ownerEmail} />
              <Row k="Ops contact" v={[w.record.research.onboarding?.opsName, w.record.research.onboarding?.opsPhone].filter(Boolean).join(' · ')} />
              <Row k="Interest" v={w.record.interest === 'maybe' ? 'neutral' : w.record.interest} /><Row k="Wants bookings" v={w.record.research.onboarding?.wantsBookings == null ? null : w.record.research.onboarding.wantsBookings ? 'Yes' : 'No'} />
              <Row k="Founder spoke" v={w.record.research.onboarding?.founderSpoke == null ? null : w.record.research.onboarding.founderSpoke ? 'Yes' : 'Not yet'} />
              <Row k="Player demand" v={`${w.demand.votes} votes · ${w.demand.requests30} slot requests (30 days)`} />
              <Row k="Intern checked" v={RESEARCH.filter(([k]) => research[k] === true).map(([, l]) => l).join(', ') + (research.phoneVerified === true ? (RESEARCH.some(([k]) => research[k] === true) ? ', phone works' : 'Phone works') : research.phoneVerified === false ? ' · phone did NOT work' : '')} />
              <Row k="Priority" v={w.record.priority ? ['', 'High', 'Normal', 'Low'][w.record.priority] : null} />
              <Row k="Intern notes" v={owner.notes || w.record.research.notes} />
            </dl>
          </PhoneFold>
          <PhoneFold title="Café details">
            <dl className="space-y-1.5">
              <Row k="Address" v={[prof.addressLine1, prof.area, prof.city, prof.state, prof.pincode].filter(Boolean).join(', ')} />
              <Row k="Map link" v={prof.googleMapsUrl} />
              <Row k="Hours" v={prof.open24h ? 'Open 24 hours' : prof.openingTime && prof.closingTime ? `${prof.openingTime} to ${prof.closingTime}` : null} />
              <Row k="Weekly off" v={prof.weeklyOff} /><Row k="Amenities" v={prof.amenities?.join(', ')} /><Row k="Description" v={prof.description} />
            </dl>
          </PhoneFold>
          <PhoneFold title="Setups and prices" hint={`${eff.setups.length + eff.activities.length}`}>
            {menus.length > 0 ? (
              <div className="mb-3 rounded-xl bg-surface p-3">
                <p className="text-caption font-semibold">Owner’s price menu: check it against the prices below. Players don’t see it.</p>
                <div className="mt-2 flex flex-wrap gap-2">{menus.map((p) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <a key={p.url} href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt="Price menu, tap to open full size" className="h-40 rounded-lg border border-border object-contain" /></a>
                ))}</div>
              </div>
            ) : <p className="mb-3 text-caption text-text-secondary">No price menu photo from the owner yet.</p>}
            {eff.setups.length === 0 && eff.activities.length === 0 ? <p className="text-body text-text-secondary">No setups added yet.</p> : (
              <ul className="space-y-2">{eff.setups.map((st) => (
                <li key={st.key} className="rounded-xl border border-border p-3 text-body">
                  <p className="font-semibold">{st.quantity} × {st.name} <span className="text-caption font-normal text-text-secondary">{st.kind.replace(/_/g, ' ')}</span></p>
                  <p>{priceText(st.price)}{st.price.confirmed ? ' · owner confirmed' : ' · not confirmed by owner'}</p>
                  {(() => { const d = [...Object.entries(st.specs || {}).filter(([k]) => k !== 'consoleModel').map(([k, v]) => `${SPEC_LABEL[k] || k} ${v}`), st.refreshRateHz ? `${st.refreshRateHz} Hz` : '', st.screen ? `Screen ${st.screen}` : '', st.controllers != null ? `${st.controllers} controllers` : '', st.playersPerSetup ? `${st.playersPerSetup} players each` : '', st.premiumZone ? 'Premium zone' : '', st.isRoom ? 'Private room' : ''].filter(Boolean); return d.length > 0 && <p className="text-caption text-text-secondary">{d.join(' · ')}</p>; })()}
                  {st.notes && <p className="text-caption text-text-secondary">Note: {st.notes}</p>}
                  <ShortPrices of={st.shortPrices} />
                  {st.packages.length > 0 && <p className="text-caption text-text-secondary">Packages: {st.packages.map((k) => `${k.minutes} min ₹${k.amount}`).join(' · ')}</p>}
                  {st.games.length > 0 && <p className="text-caption text-text-secondary">Games: {st.games.join(', ')}</p>}
                </li>))}
                {eff.activities.map((a) => (
                  <li key={a.key} className="rounded-xl border border-border p-3 text-body">
                    <p className="font-semibold">{a.quantity} × {a.customName || a.taxonomyKey.replace(/_/g, ' ')}</p>
                    <p>{priceText(a.price)}{a.price.amount != null ? (a.price.confirmed ? ' · owner confirmed' : ' · not confirmed by owner') : ''}</p>
                    <ShortPrices of={a.shortPrices} />
                    {a.packages.length > 0 && <p className="text-caption text-text-secondary">Packages: {a.packages.map((k) => `${k.minutes} min ₹${k.amount}`).join(' · ')}</p>}
                    {a.notes && <p className="text-caption text-text-secondary">Note: {a.notes}</p>}
                  </li>))}
              </ul>
            )}
          </PhoneFold>
          <PhoneFold title="Special prices and owner OK">
            <dl className="space-y-1.5">
              {EXTRAS.map(([k, l]) => <Row key={k} k={l} v={(extras as Record<string, string | undefined>)[k]} />)}
              <Row k="Taxes included" v={extras.taxesIncluded === 'yes' ? 'Yes' : extras.taxesIncluded === 'no' ? 'No, extra' : extras.taxesIncluded === 'unknown' ? 'Not known yet' : null} />
              <Row k="Owner confirmed" v={confirmed.length ? confirmed.map((c) => CONFIRM_LABEL[c] || c).join(', ') + (eff.ownerConfirmed?.by ? ` (by ${eff.ownerConfirmed.by}${eff.ownerConfirmed.at ? `, ${when(eff.ownerConfirmed.at)}` : ''})` : '') : null} />
            </dl>
          </PhoneFold>
          <PhoneFold title="What the intern did" hint={`${history.length}`}>
            {history.length === 0 ? <p className="text-body text-text-secondary">Nothing logged yet.</p> : (
              <ul className="max-h-96 space-y-1.5 overflow-y-auto">{history.map((h) => { const m = metaText(h); return <li key={h.id} className="text-body"><b>{h.kind.replace(/_/g, ' ')}</b>{h.note ? `: ${h.note}` : ''}{m && <span className="text-caption text-text-primary"> ({m})</span>} <span className="text-caption text-text-secondary">· {h.by || 'system'} · {ago(h.createdAt)}</span></li>; })}</ul>
            )}
            <p className="mt-1 text-caption text-text-secondary">{history.length} entr{history.length === 1 ? 'y' : 'ies'}{history.length >= 40 ? ' (newest 40)' : ''}</p>
            {w.tasks.length > 0 && <div className="mt-3 border-t border-border pt-3"><p className="mb-1 text-caption font-semibold">Open follow-ups</p><ul className="space-y-1">{w.tasks.map((t) => <li key={t.id} className="text-body">{TASK_LABEL[t.kind] || t.kind} · due {when(t.dueAt)}{t.note ? ` · ${t.note}` : ''}{t.escalated ? ' · escalated' : ''}</li>)}</ul></div>}
            {w.record.ownerFeedback.length > 0 && <div className="mt-3 border-t border-border pt-3"><p className="mb-1 text-caption font-semibold">What the owner said</p><ul className="space-y-1">{w.record.ownerFeedback.map((f, i) => <li key={i} className="text-body">{f.text} <span className="text-caption text-text-secondary">({f.tag})</span></li>)}</ul></div>}
          </PhoneFold>
          <PhoneFold title="Photos" hint={`${photos.filter((p) => p.category !== 'price_menu').length}`}>
            {photos.length === 0 && <p className="text-body text-text-secondary">No photos yet.</p>}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{photos.filter((p) => p.category !== 'price_menu').map((p) => {
              const off = excluded.includes(p.url) || p.source === 'permission_pending';
              return (
                <div key={p.url} className={cn('overflow-hidden rounded-xl border', off ? 'border-warning/60 opacity-60' : 'border-border')}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt={p.category} className="aspect-[4/3] w-full object-cover" />
                  <div className="p-2 text-caption"><p className="font-semibold">{p.category}{p.cover ? ' · cover' : ''}</p><p className="text-text-secondary">{p.source?.replace(/_/g, ' ') ?? 'no source'}</p>
                    {p.source !== 'permission_pending' && !p.live && <label className="mt-1 flex items-center gap-1"><input type="checkbox" checked={excluded.includes(p.url)} onChange={(e) => setExcluded(e.target.checked ? [...excluded, p.url] : excluded.filter((x) => x !== p.url))} /> Hold back</label>}</div>
                </div>
              );
            })}</div>
          </PhoneFold>
          {w.record.reviewNotes.length > 0 && <PhoneFold title="Earlier review notes" hint={`${w.record.reviewNotes.length}`}><ul className="space-y-1">{w.record.reviewNotes.map((n) => <li key={n.id} className="text-body"><b>{n.field}</b>: {n.message} <span className="text-caption text-text-secondary">({n.resolved ? 'resolved' : 'open'})</span>{n.ownerReply && <span className="block text-text-primary">Owner: “{n.ownerReply}”</span>}</li>)}</ul></PhoneFold>}
        </div>

        <div className="contents lg:block lg:space-y-5">
          <section id="decide" className="-order-1 scroll-mt-24 space-y-3 rounded-2xl border border-border bg-card p-4" aria-label="Decide">
            <h2 className="text-h3">Decide</h2>
            <button type="button" className={cn(btnPrimary, 'w-full')} disabled={!(canAct || waiting) || mustHave.length > 0 || pub.isPending} onClick={() => (logins.length && !w.owner?.handedOverAt ? setConfirm('publish') : pub.mutate(null))} data-testid="publish">{pub.isPending ? 'Publishing…' : 'Publish to KHEL-O'}</button>
            {mustHave.length > 0 && <p className="text-caption text-text-primary">You can publish once we have: <b>{mustHave.join(', ')}</b>. Ask the owner, or <Link href={`/intern/cafes/${cafeId}`} className="font-semibold text-primary-dark underline">fill it in yourself</Link>.</p>}
            {(canAct || waiting) && logins.length > 0 && !w.owner?.handedOverAt && <p className="text-caption text-text-secondary">Next you confirm who the owner is. They get the café dashboard.</p>}
            {(canAct || waiting) && logins.length === 0 && <p className="text-caption text-text-primary">Nobody has signed in for this café. You can publish it, but no one gets the dashboard until the owner signs in from their form link.</p>}
            {waiting && <p className="text-caption text-text-secondary">Sent by the owner. You can publish it or ask for changes now, no need to wait for the intern.</p>}
            {!canAct && !waiting && <p className="text-caption text-text-secondary">You can publish once the owner sends the form or the intern sends it for review.</p>}
            <div className="border-t border-border pt-3">
              <p className="mb-2 text-caption font-semibold">Ask for changes</p>
              {notes.map((n, i) => <p key={i} className="mb-1 flex justify-between text-body"><span><b>{FIELDS.find(([v]) => v === n.field)?.[1] ?? n.field}</b>: {n.message}</span><button onClick={() => setNotes(notes.filter((_, j) => j !== i))} aria-label="Remove note">✕</button></p>)}
              <div className="grid grid-cols-[1fr_auto] gap-2">
                <select aria-label="Which part" className={inputCls} value={draft.field} onChange={(e) => setDraft({ ...draft, field: e.target.value })}>{FIELDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                <textarea aria-label="What to fix" rows={2} className={cn(inputCls, 'order-last col-span-2 h-auto py-2')} value={draft.message} onChange={(e) => setDraft({ ...draft, message: e.target.value })} placeholder="What should they fix?" />
                <button className={btnSoft} disabled={!draft.message.trim()} onClick={() => { setNotes([...notes, draft]); setDraft({ ...draft, message: '' }); }}>Add another</button>
              </div>
              <button className={cn(btnSoft, 'mt-2 w-full')} disabled={!canAsk || (notes.length === 0 && !draft.message.trim()) || rc.isPending} onClick={() => rc.mutate()}>{w.owner?.submittedAt ? (w.record.assignedTo ? 'Send to the owner and the intern' : 'Send to the owner') : 'Send back to the intern'}</button>
              {w.owner?.submittedAt && <p className="mt-1 text-caption text-text-secondary">{w.owner.claimed ? 'The owner sees your note in their form and gets a notification.' : 'The owner sees your note when they open their form link. They have not signed in, so message them too.'}</p>}
            </div>
            <div className="border-t border-border pt-3">
              {reject ? (
                <div className="space-y-2"><input aria-label="Reason" className={inputCls} value={reject.reason} onChange={(e) => setReject({ ...reject, reason: e.target.value })} placeholder="Why not?" />
                  {!sentIn && <div className="flex flex-wrap gap-2">{['Permanently closed', 'Added twice', 'Not a gaming café'].map((t) => <button key={t} type="button" aria-pressed={reject.reason === t} className={cn(btnSoft, 'h-11 px-3 text-caption', reject.reason === t && 'border-text-primary')} onClick={() => setReject({ ...reject, reason: t })}>{t}</button>)}</div>}
                  {sentIn && <label className="flex items-center gap-2 text-body"><input type="checkbox" checked={reject.not} onChange={(e) => setReject({ ...reject, not: e.target.checked })} /> Also mark the café “not interested”</label>}
                  {!sentIn && <p className="text-caption text-text-secondary">The intern stops being asked to call them. Nothing is deleted.{onSite && ' Players still see it as Booking soon: to hide it, suspend it in All cafés.'}</p>}
                  <div className="flex gap-2"><button className={btnSoft} onClick={() => setReject(null)}>Cancel</button><button className={cn(btnPrimary, 'flex-1 !bg-error')} disabled={!reject.reason.trim() || rj.isPending} onClick={() => rj.mutate()}>{sentIn ? 'Confirm: don’t publish' : 'Take off the list'}</button></div></div>
              ) : <button className={cn(btnSoft, 'w-full text-error')} disabled={!(canAct || waiting || canDrop)} onClick={() => setReject({ reason: '', not: canDrop })}>{canDrop ? 'Take off the list…' : 'Don’t publish…'}</button>}
              {state === 'rejected' && w.record.rejectionReason && <p className="mt-2 text-caption text-text-primary">Reason: <b>{w.record.rejectionReason}</b></p>}
            </div>
          </section>
          {canGive && (
            <section className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50 p-4" aria-label="Give the dashboard" data-testid="give-dashboard">
              <h2 className="text-h3 text-amber-950">Nobody runs this café yet</h2>
              <p className="text-body text-amber-950">It’s published, but the owner has no dashboard. Check who they are, then give it to them.</p>
              <button type="button" className={cn(btnPrimary, 'w-full')} onClick={() => setConfirm('give')}>Give the dashboard…</button>
            </section>
          )}
          <OwnerStrip cafeId={cafeId} owner={w.owner} isAdmin noIntern={!w.record.assignedTo} onChanged={done} />
          {/* On a phone, going live only shows once the café is published: before that nothing here can be tapped. */}
          <section className={cn('space-y-3 rounded-2xl border border-border bg-card p-4', !isLive && state !== 'published' && 'hidden lg:block')} aria-label="After approval">
            <h2 className="text-h3">Status on KHEL-O: <span className={isLive ? 'text-success' : 'text-warning'}>{isLive ? 'Live' : onSite ? 'Booking soon' : 'Not on the site'}</span></h2>
            <p className="text-caption text-text-secondary">{isLive ? 'Players can book this café now.' : !onSite ? 'Players can’t see this café yet. It appears once you publish it.' : 'Players can find and follow this café, but not book yet. Demand is being collected.'}</p>
            {isLive
              ? <button className={cn(btnSoft, 'w-full')} disabled={live.isPending} onClick={() => { if (window.confirm('Take this café back to Booking soon? Players will not be able to book it.')) live.mutate(false); }}>Back to Booking soon</button>
              : <button className={cn(btnPrimary, 'w-full')} disabled={live.isPending || state !== 'published'} onClick={() => { if (window.confirm(`Go live: players will be able to book ${w.cafe.name}.${w.owner?.handedOverAt ? '' : ' Nobody at the café has the dashboard yet, so only you will see the bookings.'} Continue?`)) live.mutate(true); }} data-testid="go-live">{live.isPending ? 'Going live…' : 'Go live (bookable)'}</button>}
            {!isLive && <p className="text-caption text-text-secondary">Once live, PS5 and Xbox slots come to you as a request to confirm with the café first. A single PC is booked and paid straight away.</p>}
            {!isLive && state !== 'published' && <p className="text-caption text-text-secondary">Publish the details first. Going live is a separate step, after that.</p>}
            {waPhone
              ? <a href={`https://wa.me/${waPhone}?text=${encodeURIComponent(waText)}`} target="_blank" rel="noopener noreferrer" className={cn(btnSoft, 'flex w-full items-center justify-center gap-2')}><MessageCircle className="h-4 w-4" aria-hidden /> WhatsApp the owner ({isLive ? 'now live' : 'booking soon'})</a>
              : <p className="text-caption text-text-secondary">No owner phone on file, so there is no WhatsApp button.</p>}
            <p className="text-caption text-text-secondary">The message is honest: no guaranteed customers, but we will show the café to people searching near {area}. You can edit it in WhatsApp before sending.</p>
          </section>
        </div>
      </div>
      {confirm && w.owner && <ConfirmOwner cafeName={w.cafe.name} owner={w.owner} logins={logins} publicPhones={[w.live.profile.phone]} mode={confirm} busy={pub.isPending || give.isPending}
        onClose={() => setConfirm(null)} onYes={(email) => (confirm === 'give' ? give.mutate(email) : pub.mutate(email))} onSkip={() => pub.mutate(null)} />}
      {node}
    </div>
  );
}
