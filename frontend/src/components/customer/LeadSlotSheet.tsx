'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { BottomSheet, Button } from '@/components/ui';
import { createLeadRequest, type LeadRequest, type PlatformPref } from '@/lib/api/leadRequests';

interface LeadSlotSheetProps {
  isOpen: boolean;
  onClose: () => void;
  cafeId: string;
  cafeName: string;
  /** The setup the player tapped, when the café's rigs are known. */
  tier?: { id: string; name: string; pricePerHour: number } | null;
  /** Café hours, to offer sensible start times. */
  opensAt?: string | null;
  closesAt?: string | null;
  defaultPhone?: string | null;
  /** Games this café told us it has, so the chips match what it has. Empty = common games. */
  games?: string[];
}

const PLATFORMS: { key: PlatformPref; label: string }[] = [
  { key: 'pc', label: 'PC' },
  { key: 'ps5', label: 'PS5' },
  { key: 'xbox', label: 'Xbox' },
  { key: 'vr', label: 'VR' },
  { key: 'any', label: 'Not sure' },
];
const DEFAULT_GAMES = ['Valorant', 'GTA 6', 'GTA 5', 'CS2', 'Other'];
const SIZES = [1, 2, 3, 4, 6];
const DURATIONS = [1, 2, 3, 4];

const hourLabel = (h: number) => `${((h + 11) % 12) + 1} ${h < 12 || h === 24 ? 'AM' : 'PM'}`;
const pad = (n: number) => String(n).padStart(2, '0');
const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** "Check a slot for me": a player asks for a time at a Booking soon café. We phone the café and tell them. */
export function LeadSlotSheet({ isOpen, onClose, cafeId, cafeName, tier, opensAt, closesAt, defaultPhone, games }: LeadSlotSheetProps) {
  const days = useMemo(() => {
    const out: { iso: string; label: string }[] = [];
    const base = new Date();
    for (let i = 0; i < 7; i++) {
      const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
      out.push({ iso: isoDay(d), label: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' }) });
    }
    return out;
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  const [day, setDay] = useState(days[0].iso);
  const [hour, setHour] = useState(18);
  const [hours, setHours] = useState(2);
  const [seats, setSeats] = useState(1);
  const [platform, setPlatform] = useState<PlatformPref>('any');
  const [game, setGame] = useState<string | null>(null);
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<LeadRequest | null>(null);

  const open = Number((opensAt ?? '11:00').slice(0, 2));
  const rawClose = Number((closesAt ?? '23:00').slice(0, 2));
  const close = rawClose <= open ? rawClose + 24 : rawClose;
  const startHours = useMemo(() => {
    const out: number[] = [];
    for (let h = open; h < Math.min(close, open + 18); h++) out.push(h % 24);
    return out.length ? out : [18];
  }, [open, close]);
  const chosenHour = startHours.includes(hour) ? hour : startHours[0];
  const needsPhone = !defaultPhone;
  const phoneOk = !needsPhone || phone.replace(/\D/g, '').length >= 10;
  const gameChips = games && games.length ? [...games, 'Other'] : DEFAULT_GAMES;

  const reset = () => {
    setSent(null);
    setError(null);
  };
  const closeAll = () => {
    onClose();
    setTimeout(reset, 300);
  };

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await createLeadRequest({
        cafeId,
        hardwareTierId: tier?.id,
        platformPref: tier ? undefined : platform,
        game: game ?? undefined,
        sessionDate: day,
        startTime: `${pad(chosenHour)}:00`,
        durationHours: hours,
        seatsCount: seats,
        phone: needsPhone ? phone.trim() : undefined,
      });
      setSent(res);
    } catch (e) {
      setError((e as Error)?.message || 'We could not send that. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const chip = (on: boolean) =>
    `min-h-[40px] rounded-full border px-3.5 text-caption font-semibold transition-colors ${on ? 'border-primary bg-primary/10 text-primary-dark' : 'border-border bg-card text-text-primary'}`;

  return (
    <BottomSheet isOpen={isOpen} onClose={closeAll} ariaLabel={`Check a slot at ${cafeName}`} title={sent ? 'Request sent 🙌' : `Check a slot at ${cafeName}`}>
      {sent ? (
        <div className="mt-2 flex flex-col gap-3">
          <p className="text-body text-text-primary">
            We&apos;ll call {cafeName} and tell you if there&apos;s a seat. You&apos;ll get a message here, usually within a few hours. It isn&apos;t instant, and they may say no.
          </p>
          <p className="rounded-xl bg-surface px-3 py-2 text-caption text-text-secondary">
            {cafeName} isn&apos;t on KHEL-O yet. If they say yes, you pay the café directly. Nothing is charged by us.
          </p>
          <Link href={`/lead-requests/${sent.id}`} className="btn-depth inline-flex min-h-[48px] items-center justify-center rounded-2xl bg-primary px-6 font-heading text-btn font-semibold text-white">
            See my request
          </Link>
          <button type="button" onClick={closeAll} className="min-h-[44px] text-body font-semibold text-text-secondary">Done</button>
        </div>
      ) : (
        <div className="mt-2 flex flex-col gap-4">
          <p className="text-caption text-text-secondary">
            {tier ? `${tier.name} · about ₹${tier.pricePerHour}/hr, the café's own price. ` : ''}We phone them and tell you if the seat is free. No payment here.
          </p>

          {!tier && (
            <div>
              <div className="mb-1.5 text-caption font-semibold text-text-primary">What do you want to play on</div>
              <div className="flex flex-wrap gap-2">
                {PLATFORMS.map((p) => (
                  <button key={p.key} type="button" onClick={() => setPlatform(p.key)} aria-pressed={platform === p.key} className={chip(platform === p.key)}>{p.label}</button>
                ))}
              </div>
            </div>
          )}

          <div>
            <div className="mb-1.5 text-caption font-semibold text-text-primary">Which game (optional)</div>
            <div className="flex flex-wrap gap-2">
              {gameChips.map((g) => (
                <button key={g} type="button" onClick={() => setGame(game === g ? null : g)} aria-pressed={game === g} className={chip(game === g)}>{g}</button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1.5 text-caption font-semibold text-text-primary">Day</div>
            <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
              {days.map((d) => (
                <button key={d.iso} type="button" onClick={() => setDay(d.iso)} aria-pressed={day === d.iso} className={`${chip(day === d.iso)} flex-none whitespace-nowrap`}>{d.label}</button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block text-caption font-semibold text-text-primary">
              Start time
              <select value={chosenHour} onChange={(e) => setHour(Number(e.target.value))} className="mt-1 min-h-[44px] w-full rounded-xl border border-border bg-card px-3 text-body font-normal">
                {startHours.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
              </select>
            </label>
            <label className="block text-caption font-semibold text-text-primary">
              For how long
              <select value={hours} onChange={(e) => setHours(Number(e.target.value))} className="mt-1 min-h-[44px] w-full rounded-xl border border-border bg-card px-3 text-body font-normal">
                {DURATIONS.map((h) => <option key={h} value={h}>{h} hr</option>)}
              </select>
            </label>
          </div>

          <div>
            <div className="mb-1.5 text-caption font-semibold text-text-primary">How many of you</div>
            <div className="flex flex-wrap gap-2">
              {SIZES.map((n) => (
                <button key={n} type="button" onClick={() => setSeats(n)} aria-pressed={seats === n} className={chip(seats === n)}>{n === 6 ? '5+' : n}</button>
              ))}
            </div>
          </div>

          {needsPhone && (
            <label className="block text-caption font-semibold text-text-primary">
              Your mobile number
              <input type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98765 43210"
                className="mt-1 min-h-[48px] w-full rounded-xl border border-border bg-card px-3 text-body font-normal" />
            </label>
          )}

          {error && <p role="alert" className="rounded-xl bg-error/10 px-3 py-2 text-body text-error">{error}</p>}
          <Button fullWidth size="lg" onClick={send} disabled={busy || !phoneOk}>{busy ? 'Sending…' : 'Ask the café'}</Button>
          <button type="button" onClick={closeAll} className="min-h-[44px] text-body font-semibold text-text-secondary">Not now</button>
        </div>
      )}
    </BottomSheet>
  );
}
