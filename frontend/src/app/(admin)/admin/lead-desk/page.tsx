'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, Check, Download, ExternalLink, MapPin, MessageCircle, Phone, Search, X } from 'lucide-react';
import {
  LEAD_STATUSES,
  addLeadLog,
  decideLeadRequest,
  getLeadDesk,
  getLeadLog,
  markPlayerTold,
  leadDeskCsvUrl,
  patchLeadCafe,
  type LeadCafeRow,
  type LeadLogEntry,
  type LeadOutcome,
  type LeadProfilePatch,
  type LeadStatus,
  type WaitingRequest,
} from '@/lib/api/leadRequests';
import { apiClient } from '@/lib/api/client';
import { Modal, EmptyState, ErrorState, PageSpinner } from '@/components/ui';
import { OnboardCard } from '@/components/admin/OnboardCard';
import { OwnerContact, PersonLink, PlayerFactsLine } from '@/components/admin/PersonBits';
import { SetupsEditor } from '@/components/admin/SetupsEditor';

const STATUS_TONE: Record<LeadStatus, string> = {
  new: 'bg-surface text-text-secondary',
  contacted: 'bg-warning/15 text-[#8a5a00]',
  interested: 'bg-primary/10 text-primary-dark',
  onboarding: 'bg-primary/10 text-primary-dark',
  joined: 'bg-success/15 text-[#0b7a57]',
  declined: 'bg-error/10 text-error',
  dead: 'bg-surface text-text-secondary',
};
const GAME_LABEL: Record<string, string> = { gta6: 'GTA 6', valorant: 'Valorant', gta5: 'GTA 5' };

const dayLabel = (iso: string) =>
  new Date(`${iso}T12:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
const ago = (iso: string | null) => {
  if (!iso) return 'never';
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
};
const kfmt = (n: number | null) => (n == null ? '–' : n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}K` : String(n));

const btn = 'inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-caption font-bold text-text-primary hover:bg-surface';

/* ── One waiting request, answered in one tap ───────────────────────── */
function WaitingLine({ w, onDone }: { w: WaitingRequest; onDone: () => void }) {
  const [mode, setMode] = useState<'none' | 'unavailable' | 'alternative'>('none');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const run = useMutation({
    mutationFn: (v: { outcome: LeadOutcome; note?: string; suggestion?: string }) => decideLeadRequest(w.id, v),
    onSuccess: () => {
      setError(null);
      setMode('none');
      onDone();
    },
    onError: (e) => setError((e as Error).message),
  });
  const told = useMutation({ mutationFn: () => markPlayerTold(w.id), onSettled: onDone });
  const first = w.player.trim().split(/\s+/)[0] || 'the player';
  const what = w.platformPref !== 'any' ? w.platformPref.toUpperCase() : 'any setup';
  return (
    <li className="flex flex-col gap-2 rounded-xl bg-surface px-3 py-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="text-body font-semibold text-text-primary">
          {dayLabel(w.date)}, {w.startTime} · {w.hours} hr · {w.seats} {w.seats === 1 ? 'player' : 'players'}
        </p>
        <p className="text-caption text-text-secondary">{what}{w.game ? ` · ${w.game}` : ''}</p>
      </div>
      <p className="text-caption text-text-secondary">
        <PersonLink id={w.playerId}>{w.player || 'Player'}</PersonLink> · {w.phone ? <a href={`tel:${w.phone}`} className="font-semibold text-text-primary underline">{w.phone}</a> : 'no phone'}{w.email ? ` · ${w.email}` : ''} · {w.reference}
      </p>
      <PlayerFactsLine facts={w.facts} />
      {w.replyUrl && (
        <a
          href={w.replyUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => told.mutate()}
          data-testid="tell-player"
          className={`inline-flex min-h-[48px] w-full items-center justify-center gap-1.5 rounded-xl px-3 text-body font-bold ${w.toldAt ? 'border border-border bg-card text-text-primary hover:bg-surface' : 'btn-depth bg-[#0b7a57] text-white [--edge:#075a40]'}`}
        >
          <MessageCircle className="h-5 w-5 flex-none" aria-hidden /> {w.toldAt ? `WhatsApp ${first} again` : `WhatsApp ${first}: not on KHEL-O yet`}
        </a>
      )}
      {w.toldAt && (
        <button type="button" disabled={run.isPending} onClick={() => run.mutate({ outcome: 'not_joined' })} data-testid="told-done" className="btn-depth inline-flex min-h-[48px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#0b7a57] px-4 text-body font-bold text-white [--edge:#075a40] disabled:opacity-60">
          <Check className="h-5 w-5" aria-hidden /> I sent it, close this request
        </button>
      )}
      {w.replyUrl && mode === 'none' && <p className="text-caption text-text-secondary">Or, if you called the café:</p>}
      {mode === 'none' ? (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" disabled={run.isPending} onClick={() => run.mutate({ outcome: 'available' })} className={`${btn} justify-center text-[#0b7a57] disabled:opacity-60`}>
            <Check className="h-4 w-4" aria-hidden /> Seat free
          </button>
          <button type="button" onClick={() => setMode('unavailable')} className={`${btn} justify-center text-error`}>
            <X className="h-4 w-4" aria-hidden /> Not free
          </button>
          <button type="button" onClick={() => setMode('alternative')} className={`${btn} justify-center`}>Other time</button>
          <button type="button" disabled={run.isPending} onClick={() => run.mutate({ outcome: 'no_answer' })} className={`${btn} justify-center`}>Didn’t pick up</button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={300}
            placeholder={mode === 'alternative' ? 'e.g. 8–10 PM is free' : 'Optional note for the player'}
            className="min-h-[44px] rounded-xl border border-border bg-card px-3 text-body"
          />
          <div className="flex gap-2">
            <button
              type="button"
              disabled={run.isPending || (mode === 'alternative' && text.trim().length < 2)}
              onClick={() => run.mutate(mode === 'alternative' ? { outcome: 'alternative', suggestion: text.trim() } : { outcome: 'unavailable', note: text.trim() || undefined })}
              className="btn-depth min-h-[40px] rounded-xl bg-primary px-4 text-caption font-bold text-white disabled:opacity-60"
            >
              Tell the player
            </button>
            <button type="button" onClick={() => setMode('none')} className="min-h-[40px] px-3 text-caption font-semibold text-text-secondary">Cancel</button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-caption text-error">{error}</p>}
    </li>
  );
}

/* ── Profile / call log modal ───────────────────────────────────────── */
function ProfileModal({ row, onClose, onSaved }: { row: LeadCafeRow; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    leadStatus: row.leadStatus,
    leadOwnerName: row.ownerName ?? '',
    leadOwnerPhone: row.ownerPhone ?? '',
    phoneNumber: row.phone ?? '',
    leadInstagram: row.instagram ?? '',
    leadIgFollowers: row.followers != null ? String(row.followers) : '',
    leadWebsite: row.website ?? '',
    googleMapsUrl: row.mapsUrl ?? '',
    leadNotes: row.notes ?? '',
    leadNextFollowUp: row.nextFollowUp ?? '',
    rigsConfirmed: Boolean(row.rigsConfirmedAt),
    games: { gta6: row.games.gta6 ?? 'unknown', valorant: row.games.valorant ?? 'unknown', gta5: row.games.gta5 ?? 'unknown' } as Record<string, 'yes' | 'no' | 'unknown'>,
  });
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const qc = useQueryClient();
  const log = useQuery({ queryKey: ['admin', 'lead-log', row.id], queryFn: () => getLeadLog(row.id) });
  const save = useMutation({
    mutationFn: () => {
      const body: LeadProfilePatch = {
        leadStatus: f.leadStatus,
        leadOwnerName: f.leadOwnerName || null,
        leadOwnerPhone: f.leadOwnerPhone || null,
        leadInstagram: f.leadInstagram || null,
        leadIgFollowers: f.leadIgFollowers ? Number(f.leadIgFollowers) : null,
        leadWebsite: f.leadWebsite || null,
        googleMapsUrl: f.googleMapsUrl || null,
        leadNotes: f.leadNotes || null,
        leadNextFollowUp: f.leadNextFollowUp || null,
        leadGames: f.games,
        rigsConfirmed: f.rigsConfirmed,
      };
      if (f.phoneNumber && f.phoneNumber !== (row.phone ?? '')) body.phoneNumber = f.phoneNumber;
      return patchLeadCafe(row.id, body);
    },
    onSuccess: () => {
      onSaved();
      onClose();
    },
    onError: (e) => setError((e as Error).message),
  });
  const logIt = useMutation({
    mutationFn: (kind: 'call_connected' | 'no_answer' | 'whatsapp_sent' | 'wrong_number' | 'note') => addLeadLog(row.id, { kind, note: note.trim() || undefined }),
    onSuccess: () => {
      setNote('');
      qc.invalidateQueries({ queryKey: ['admin', 'lead-log', row.id] });
      onSaved();
    },
    onError: (e) => setError((e as Error).message),
  });
  const input = 'mt-1 min-h-[44px] w-full rounded-xl border border-border bg-card px-3 text-body font-normal';
  const lab = 'block text-caption font-semibold text-text-primary';

  return (
    <Modal isOpen onClose={onClose} title={row.name} size="full">
      <div className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={lab}>Stage
            <select value={f.leadStatus} onChange={(e) => setF({ ...f, leadStatus: e.target.value as LeadStatus })} className={input}>
              {LEAD_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </label>
          <label className={lab}>Next follow-up
            <input type="date" value={f.leadNextFollowUp} onChange={(e) => setF({ ...f, leadNextFollowUp: e.target.value })} className={input} />
          </label>
          <label className={lab}>Café phone
            <input type="tel" value={f.phoneNumber} onChange={(e) => setF({ ...f, phoneNumber: e.target.value })} placeholder="+91…" className={input} />
          </label>
          <label className={lab}>Owner name
            <input value={f.leadOwnerName} onChange={(e) => setF({ ...f, leadOwnerName: e.target.value })} className={input} />
          </label>
          <label className={lab}>Owner mobile
            <input type="tel" value={f.leadOwnerPhone} onChange={(e) => setF({ ...f, leadOwnerPhone: e.target.value })} placeholder="+91…" className={input} />
          </label>
          <label className={lab}>Instagram (handle)
            <input value={f.leadInstagram} onChange={(e) => setF({ ...f, leadInstagram: e.target.value })} placeholder="abc.gaming" className={input} />
          </label>
          <label className={lab}>Instagram followers
            <input type="number" min={0} value={f.leadIgFollowers} onChange={(e) => setF({ ...f, leadIgFollowers: e.target.value })} className={input} />
          </label>
          <label className={lab}>Website
            <input value={f.leadWebsite} onChange={(e) => setF({ ...f, leadWebsite: e.target.value })} placeholder="https://" className={input} />
          </label>
        </div>
        <div className="rounded-2xl border border-border p-3">
          <p className="text-body font-bold text-text-primary">Setups and prices</p>
          <p className="mb-3 text-caption text-text-secondary">Type in what the café told you. Players see these on the café page and can ask us to check a slot.</p>
          <SetupsEditor cafeId={row.id} confirmed={Boolean(row.rigsConfirmedAt)} onSaved={(ok) => { if (ok) setF((x) => ({ ...x, rigsConfirmed: true })); onSaved(); }} />
        </div>
        <OnboardCard cafeId={row.id} cafeName={row.name} onLive={() => { onSaved(); onClose(); }} />
        <label className={lab}>Google Maps link (the exact pin)
          <input value={f.googleMapsUrl} onChange={(e) => setF({ ...f, googleMapsUrl: e.target.value })} placeholder="https://maps.app.goo.gl/…" className={input} />
        </label>

        <div className="rounded-2xl border border-border p-3">
          <label className="flex items-center gap-3 text-body font-semibold text-text-primary">
            <input type="checkbox" checked={f.rigsConfirmed} onChange={(e) => setF({ ...f, rigsConfirmed: e.target.checked })} className="h-5 w-5" />
            Rigs confirmed by phone
          </label>
          <p className="mt-0.5 text-caption text-text-secondary">Tick this after the call. Players then see “Confirmed by phone” on the setups and the games below.</p>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {Object.keys(GAME_LABEL).map((k) => (
              <label key={k} className={lab}>{GAME_LABEL[k]}
                <select value={f.games[k]} onChange={(e) => setF({ ...f, games: { ...f.games, [k]: e.target.value as 'yes' | 'no' | 'unknown' } })} className={input}>
                  <option value="unknown">Don’t know</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </select>
              </label>
            ))}
          </div>
          
        </div>

        <label className={lab}>Private notes
          <textarea value={f.leadNotes} onChange={(e) => setF({ ...f, leadNotes: e.target.value })} rows={5} className={`${input} py-2`} />
        </label>

        {error && <p role="alert" className="rounded-xl bg-error/10 px-3 py-2 text-caption text-error">{error}</p>}
        <div className="flex gap-2">
          <button type="button" disabled={save.isPending} onClick={() => save.mutate()} className="btn-depth min-h-[48px] rounded-xl bg-primary px-6 text-body font-bold text-white disabled:opacity-60">
            {save.isPending ? 'Saving…' : 'Save'}
          </button>
          <button type="button" onClick={onClose} className="min-h-[48px] px-4 text-body font-semibold text-text-secondary">Close</button>
        </div>

        <div className="border-t border-border pt-4">
          <h3 className="font-heading text-h4 text-text-primary">Call log</h3>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What happened on this call?" maxLength={1000} className={input} />
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={() => logIt.mutate('call_connected')} className={btn}>Spoke to them</button>
            <button type="button" onClick={() => logIt.mutate('no_answer')} className={btn}>No answer</button>
            <button type="button" onClick={() => logIt.mutate('whatsapp_sent')} className={btn}>WhatsApp sent</button>
            <button type="button" onClick={() => logIt.mutate('wrong_number')} className={btn}>Wrong number</button>
            <button type="button" disabled={!note.trim()} onClick={() => logIt.mutate('note')} className={btn}>Just a note</button>
          </div>
          <ul className="mt-3 flex flex-col gap-1.5">
            {(log.data ?? []).map((l: LeadLogEntry) => (
              <li key={l.id} className="text-caption text-text-secondary">
                <b className="text-text-primary">{l.kind.replace('_', ' ')}</b> · {new Date(l.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })}
                {l.note ? ` · ${l.note}` : ''}
              </li>
            ))}
            {log.data?.length === 0 && <li className="text-caption text-text-secondary">Nothing logged yet.</li>}
          </ul>
        </div>
      </div>
    </Modal>
  );
}

/* ── One café ───────────────────────────────────────────────────────── */
function CafeCard({ row, onChanged, onEdit }: { row: LeadCafeRow; onChanged: () => void; onEdit: () => void }) {
  const [showPitch, setShowPitch] = useState(false);
  const logWa = useMutation({ mutationFn: () => addLeadLog(row.id, { kind: 'whatsapp_sent', note: 'Pitch via WhatsApp button' }), onSuccess: onChanged });
  const due = row.nextFollowUp && Date.parse(`${row.nextFollowUp}T23:59:59+05:30`) < Date.now();
  const gameBits = row.rigsConfirmedAt ? Object.entries(row.games).filter(([, v]) => v === 'yes').map(([k]) => GAME_LABEL[k]).filter(Boolean) : [];

  return (
    <article className={`flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-card ${row.waitingCount > 0 ? 'border-primary' : 'border-border'}`}>
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-heading text-body-emphasis font-bold text-text-primary">{row.name}</h2>
          <p className="text-caption text-text-secondary">{[row.area, row.city].filter(Boolean).join(', ')}</p>
        </div>
        <span className={`flex-none rounded-full px-2.5 py-1 text-caption font-bold ${STATUS_TONE[row.leadStatus]}`}>
          {LEAD_STATUSES.find((s) => s.value === row.leadStatus)?.label}
        </span>
      </header>

      {/* The numbers you quote on the call */}
      <dl className="grid grid-cols-4 gap-2 text-center">
        {[
          ['Votes', `${row.votes}/${row.goal}`],
          ['Asked 30d', row.requests30],
          ['Players', row.players30],
          ['Went', row.attended30],
        ].map(([k, v]) => (
          <div key={String(k)} className="rounded-xl bg-surface px-1 py-1.5">
            <dd className="font-data text-body-emphasis font-bold text-text-primary">{v}</dd>
            <dt className="text-[11px] text-text-secondary">{k}</dt>
          </div>
        ))}
      </dl>

      <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-caption text-text-secondary">
        {row.instagram && (
          <a href={`https://instagram.com/${row.instagram}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-primary-dark hover:underline">
            <Camera className="h-3.5 w-3.5" aria-hidden /> @{row.instagram} · {kfmt(row.followers)}
          </a>
        )}
        <span>Last contact: {ago(row.lastContactedAt)}</span>
        {row.nextFollowUp && <span className={due ? 'font-bold text-error' : ''}>Follow up {row.nextFollowUp}{due ? ' (overdue)' : ''}</span>}
        {row.rigsConfirmedAt && <span className="font-semibold text-[#0b7a57]">Rigs confirmed{gameBits.length ? ` · ${gameBits.join(', ')}` : ''}</span>}
        {!row.hasPhone && <span className="font-semibold text-error">No phone yet</span>}
      </p>

      {(row.waitingCount > 0 || row.ownerName || row.ownerPhone || row.intros.length > 0) && (
        <OwnerContact c={row} onAdd={onEdit} />
      )}

      {row.waitingCount > 0 && (
        <section aria-label={`${row.waitingCount} waiting requests`}>
          <p className="mb-1.5 text-caption font-bold text-primary-dark">
            {row.waitingCount} {row.waitingCount === 1 ? 'player is' : 'players are'} waiting for an answer.
          </p>
          <ul className="flex flex-col gap-2">
            {row.waiting.map((w) => <WaitingLine key={w.id} w={w} onDone={onChanged} />)}
          </ul>
        </section>
      )}

      <div className="flex flex-wrap gap-2">
        {row.callUrl && <a href={row.callUrl} className={btn}><Phone className="h-4 w-4" aria-hidden /> Call</a>}
        {row.whatsappUrl ? (
          <a href={row.whatsappUrl} target="_blank" rel="noopener noreferrer" onClick={() => logWa.mutate()} className={btn}>
            <MessageCircle className="h-4 w-4 text-[#25D366]" aria-hidden /> WhatsApp the owner
          </a>
        ) : null}
        {row.mapsUrl && <a href={row.mapsUrl} target="_blank" rel="noopener noreferrer" className={btn}><MapPin className="h-4 w-4" aria-hidden /> Maps</a>}
        {row.slug && <a href={`/cafe/${row.slug}`} target="_blank" rel="noopener noreferrer" className={btn}><ExternalLink className="h-4 w-4" aria-hidden /> Page</a>}
        <button type="button" onClick={() => setShowPitch((v) => !v)} className={btn}>Pitch</button>
        <button type="button" onClick={onEdit} className={btn}>Edit · log</button>
      </div>
      {showPitch && <p className="rounded-xl bg-surface px-3 py-2 text-caption text-text-primary">{row.pitch}</p>}
    </article>
  );
}

/* ── The page ───────────────────────────────────────────────────────── */
export default function AdminLeadDeskPage() {
  const qc = useQueryClient();
  const [city, setCity] = useState('');
  const [stage, setStage] = useState('');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<string | null>(null);
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['admin', 'lead-desk', city, stage, q],
    queryFn: () => getLeadDesk({ city: city || undefined, leadStatus: stage || undefined, q: q || undefined }),
    refetchInterval: 30_000,
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'lead-desk'] });
    qc.invalidateQueries({ queryKey: ['admin', 'lead-waiting-count'] });
  };
  const editing = useMemo(() => data?.items.find((r) => r.id === edit) ?? null, [data, edit]);

  const downloadCsv = async () => {
    const res = await apiClient.get(leadDeskCsvUrl, { responseType: 'blob' });
    const url = URL.createObjectURL(res.data as Blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'lead-desk.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const chip = (on: boolean) =>
    `min-h-[40px] shrink-0 whitespace-nowrap rounded-full border px-3.5 text-caption font-bold ${on ? 'border-primary bg-primary text-white' : 'border-border bg-card text-text-primary'}`;

  return (
    <div className="flex flex-col gap-4 pb-12">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-heading text-h2 font-bold text-text-primary">Café outreach</h1>
          <p className="text-body text-text-secondary">Booking soon cafés, the players asking for them, and the owner pitch. Cafés with waiting players come first.</p>
        </div>
        <button type="button" onClick={downloadCsv} className={btn}><Download className="h-4 w-4" aria-hidden /> Export CSV</button>
      </div>

      {data && (
        <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Outreach stage">
          <button role="tab" aria-selected={stage === ''} onClick={() => setStage('')} className={chip(stage === '')}>
            All {Object.values(data.funnel).reduce((a, b) => a + b, 0)}
          </button>
          {LEAD_STATUSES.map((s) => (
            <button key={s.value} role="tab" aria-selected={stage === s.value} onClick={() => setStage(s.value)} className={chip(stage === s.value)}>
              {s.label} {data.funnel[s.value] ?? 0}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search café, area or Instagram" className="min-h-[44px] w-full rounded-xl border border-border bg-card pl-9 pr-3 text-body" />
        </div>
        <select value={city} onChange={(e) => setCity(e.target.value)} aria-label="City" className="min-h-[44px] rounded-xl border border-border bg-card px-3 text-body">
          <option value="">All cities</option>
          {Object.entries(data?.cities ?? {}).map(([c, n]) => <option key={c} value={c}>{c} ({n})</option>)}
        </select>
      </div>

      {isLoading ? (
        <PageSpinner label="Loading cafés" />
      ) : isError || !data ? (
        <ErrorState title="Couldn't load the outreach list" message={(error as Error)?.message || 'Failed to fetch.'} onRetry={() => refetch()} />
      ) : data.items.length === 0 ? (
        <EmptyState title="No cafés match" description="Clear a filter, or import researched cafés with scripts/import_lead_cafes.py." />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {data.items.map((r) => <CafeCard key={r.id} row={r} onChanged={refresh} onEdit={() => setEdit(r.id)} />)}
        </div>
      )}

      {editing && <ProfileModal key={editing.id} row={editing} onClose={() => setEdit(null)} onSaved={refresh} />}
    </div>
  );
}
