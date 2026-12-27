import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import type { CafeContact, PlayerFacts } from '@/lib/api/adminBehaviour';

/** A person's name that opens everything they did. */
export function PersonLink({ id, children }: { id: string; children: ReactNode }) {
  return (
    <Link href={`/admin/analytics/people/${id}`} prefetch={false} className="-my-2 inline-flex items-center gap-0.5 py-2 font-semibold text-primary-dark hover:underline">
      {children}<ChevronRight className="h-3.5 w-3.5 flex-none" aria-hidden />
    </Link>
  );
}

const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
const seen = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

/** "Never booked · asked 2 times · joined 27 Dec · from Chennai · last seen 27 Dec, 8:03 pm" */
export function PlayerFactsLine({ facts: f }: { facts: PlayerFacts | null | undefined }) {
  if (!f) return null;
  const bits = [
    f.paidBookings ? `${f.paidBookings} paid ${f.paidBookings === 1 ? 'booking' : 'bookings'}, ₹${Math.round(f.spent).toLocaleString('en-IN')}` : 'Never booked',
    f.requests ? `asked ${f.requests} ${f.requests === 1 ? 'time' : 'times'}` : null,
    `joined ${day(f.joinedAt)}`,
    f.city ? `from ${f.city}` : null,
    f.source ? `found us via ${f.source}` : null,
    f.lastSeenAt ? `last seen ${seen(f.lastSeenAt)}` : null,
  ].filter(Boolean);
  return <p className="text-caption text-text-secondary">{bits.join(' · ')}</p>;
}

type Contact = Pick<CafeContact, 'name' | 'city' | 'phone' | 'instagram' | 'website' | 'ownerName' | 'ownerPhone' | 'intros'>;
const tel = 'font-semibold text-text-primary underline tabular-nums';
const out = 'font-semibold text-primary-dark hover:underline';

/** Everything we know about how to reach the owner, and where to look when we know nothing. */
export function OwnerContact({ c, onAdd }: { c: Contact; onAdd?: () => void }) {
  const known = Boolean(c.ownerName || c.ownerPhone);
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-border px-3 py-2 text-caption text-text-secondary">
      <p>
        <span className="font-bold text-text-primary">Owner: </span>
        {known ? <>{c.ownerName ?? 'name not known'}{c.ownerPhone ? <> · <a href={`tel:${c.ownerPhone}`} className={tel}>{c.ownerPhone}</a></> : ' · no personal number'}</> : 'not known yet'}
        {!known && onAdd && <> · <button type="button" onClick={onAdd} className={out}>Add</button></>}
      </p>
      <p>
        <span className="font-bold text-text-primary">Café number: </span>
        {c.phone ? <a href={`tel:${c.phone}`} className={tel}>{c.phone}</a> : 'none saved'}
      </p>
      {c.intros.map((i) => (
        <p key={`${i.ownerPhone}-${i.by}`}>
          <span className="font-bold text-text-primary">From a player: </span>
          {i.ownerName} · <a href={`tel:${i.ownerPhone}`} className={tel}>{i.ownerPhone}</a> ({i.by}, {i.relation}{i.consent ? ', owner is fine with a call' : ', owner not asked yet'}){i.note ? ` “${i.note}”` : ''}
        </p>
      ))}
      <p className="flex flex-wrap gap-x-3">
        {c.instagram && <a href={`https://instagram.com/${c.instagram}`} target="_blank" rel="noopener noreferrer" className={out}>Instagram</a>}
        {c.website && <a href={/^https?:/i.test(c.website) ? c.website : `https://${c.website}`} target="_blank" rel="noopener noreferrer" className={out}>Website</a>}
        {!known && <a href={`https://www.google.com/search?q=${encodeURIComponent(`${c.name} ${c.city} owner contact`)}`} target="_blank" rel="noopener noreferrer" className={out}>Search Google for the owner</a>}
      </p>
    </div>
  );
}
