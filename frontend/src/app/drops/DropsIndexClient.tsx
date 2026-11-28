'use client';

import { customerPrice } from '@/lib/format';
import { GTA6_PINNED_ORDER } from '@/constants/gta6';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { getGta6Config } from '@/lib/api/gta6Requests';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, LocateFixed, MapPin } from 'lucide-react';
import { CustomerShell } from '@/components/layout/CustomerShell';
import { dropArt } from '@/components/customer/HomeTabs';
import { CampaignJoinStrip, CommunityInviteCard } from '@/components/customer/CommunityInvite';
import { listDrops, type DropListItem } from '@/lib/api/drops';
import { trackAction } from '@/lib/api/analyticsEvents';
import { clock, distanceKm, gameKey, rupees } from '@/lib/drops';
import { useLocationStore } from '@/store/locationStore';

type Row = DropListItem & { km: number | null };

const kmText = (km: number) => (km < 1 ? `${Math.max(100, Math.round(km * 10) * 100)} m away` : `${km.toFixed(km < 10 ? 1 : 0)} km away`);

/** Every café taking seats, nearest first once we know where you are.
 *  With a game picked (?game=gta6) it is the "pick your café" step before the drop page. */
export function DropsIndexClient({ initial, game }: { initial: DropListItem[] | null; game: string | null }) {
  const { data, isError, refetch } = useQuery({
    queryKey: ['home-drops'],
    queryFn: listDrops,
    staleTime: 60_000,
    retry: false,
    initialData: initial ?? undefined,
  });
  const { userLat, userLng, selectedCity, setUserCoords } = useLocationStore();
  const [mounted, setMounted] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  useEffect(() => setMounted(true), []);

  const key = game ? gameKey(game) : null;
  const here = useMemo(
    () => (mounted && userLat != null && userLng != null ? { lat: userLat, lng: userLng } : null),
    [mounted, userLat, userLng],
  );
  const city = mounted && selectedCity && selectedCity !== 'All Cities' ? selectedCity.toLowerCase() : null;

  const all = useMemo(() => data ?? [], [data]);
  const games = useMemo(() => {
    const seen = new Map<string, string>();
    for (const d of all) if (!seen.has(gameKey(d.game))) seen.set(gameKey(d.game), d.game);
    return Array.from(seen, ([k, name]) => ({ key: k, name }));
  }, [all]);
  const picked = key ? games.find((g) => g.key === key) ?? null : null;

  const rows: Row[] = useMemo(() => {
    const list = all
      .filter((d) => !key || gameKey(d.game) === key)
      .map((d) => ({
        ...d,
        km: here && d.cafe.lat != null && d.cafe.lng != null ? distanceKm(here.lat, here.lng, d.cafe.lat, d.cafe.lng) : null,
      }));
    const open = (d: Row) => (d.state === 'open' || d.state === 'early' ? 0 : 1);
    const inCity = (d: Row) => (city && d.cafe.city?.toLowerCase() === city ? 0 : 1);
    // GTA 6: the pinned order in constants/gta6.ts (XQZ, KP Gaming Hub, SD Elite, AdamsDen), then the rest.
    const pin = (d: Row) => {
      if (key !== 'gta6') return 99;
      const i = GTA6_PINNED_ORDER.indexOf(d.cafe.id);
      return i < 0 ? 99 : i;
    };
    return list.sort(
      (a, b) =>
        pin(a) - pin(b) ||
        open(a) - open(b) ||
        (a.km != null && b.km != null ? a.km - b.km : a.km != null ? -1 : b.km != null ? 1 : inCity(a) - inCity(b)) ||
        a.cafe.name.localeCompare(b.cafe.name),
    );
  }, [all, key, here, city]);

  const locate = () => {
    if (!navigator.geolocation) {
      setLocError('This phone cannot share its location. The list below shows every café.');
      return;
    }
    setLocating(true);
    setLocError(null);
    trackAction('drops_locate_tap', { game: key });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserCoords(pos.coords.latitude, pos.coords.longitude);
        setLocating(false);
      },
      () => {
        setLocError('We could not get your location. Allow it in your browser, or pick from the list.');
        setLocating(false);
      },
      { timeout: 8000 },
    );
  };

  // The game is out: a time in the café's normal hours is a normal booking, paid in full.
  // Only late-night or early-morning launch sessions are still reserved with a small fee.
  const casual = rows.length > 0 && rows.every((d) => d.casual);
  // Launch week: GTA 6 times are asked for on the drop page (day, console, slider), not booked on the café page.
  const { data: gta6Cfg } = useQuery({ queryKey: ['gta6-config'], queryFn: getGta6Config, staleTime: 60_000, retry: false });
  const asking = casual && !!gta6Cfg?.enabled;
  const special = rows.some((d) => d.hasSpecial);
  // One game on (GTA 6): name it in the headline, ad visitors land here and must see it in a second.
  const only = !picked && games.length === 1 ? games[0] : null;
  const title = picked
    ? casual ? `Play ${picked.name}: pick your café` : `${picked.name}: pick your café`
    : casual ? (only ? `Play ${only.name} at a café near you` : 'Play it at a café') : 'Launch drops';
  const cafes = rows.length;
  const xqzFirst = key === 'gta6' && rows.length > 0 && /xqz/i.test(rows[0].cafe.name);
  // How many cafés are pinned at the top (XQZ, then SD Elite): the "nearest" tag goes on the first one after them.
  const pinnedCount = key === 'gta6' ? rows.filter((d) => GTA6_PINNED_ORDER.includes(d.cafe.id)).length : 0;
  const nearestWord = xqzFirst ? 'Lowest prices first, then nearest to you.' : 'Nearest to you first.';
  // Distances only work for cafés with a map pin. Never promise "nearest first" without one.
  const cheapest = rows.length ? Math.min(...rows.map((d) => customerPrice(Math.round(d.pricePerHour)))) : 0;
  const sorted = rows.some((d) => d.km != null);
  const canSort = rows.some((d) => d.cafe.lat != null && d.cafe.lng != null);

  return (
    <CustomerShell>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
        <header>
          <h1 className="text-balance font-heading text-h1 font-bold text-text-primary">{title}</h1>
          <p className="mt-1 text-body text-text-secondary">
            {data === undefined
              ? 'Loading cafés…'
              : cafes === 0
              ? 'No café is taking seats right now.'
              : picked
              ? casual
                ? `${key === 'gta6' && cheapest ? `GTA 6 starts from ₹${cheapest}/hr. ` : ''}${cafes} ${cafes === 1 ? 'café has' : 'cafés have'} it. ${sorted ? `${nearestWord} ` : ''}Tap a café, pick a time and book like any other slot.`
                : `${cafes} ${cafes === 1 ? 'café is' : 'cafés are'} taking seats. ${sorted ? nearestWord : 'Tap a café to see days and times.'}`
              : casual
              ? `${cafes} ${cafes === 1 ? 'café has' : 'cafés have'} it. Pick a café, pick a time and pay online. Walk in with a QR pass.`
              : 'Reserve a seat by paying 50% in advance. You pay the rest at the café.'}
          </p>
        </header>

        {/* Other games, when there is more than one drop running */}
        {games.length > 1 && (
          <nav aria-label="Games" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
            {[{ key: '', name: 'All games' }, ...games].map((g) => {
              const on = (key ?? '') === g.key;
              return (
                <Link
                  key={g.key || 'all'}
                  href={g.key ? `/drops?game=${g.key}` : '/drops'}
                  aria-current={on ? 'page' : undefined}
                  className={`flex min-h-[44px] flex-none items-center rounded-full border px-4 text-caption font-bold transition-colors ${
                    on ? 'border-primary bg-primary text-white' : 'border-border bg-card text-text-primary hover:border-primary/50'
                  }`}
                >
                  {g.name}
                </Link>
              );
            })}
          </nav>
        )}

        {/* Nearest first needs a location; one tap, and it is remembered */}
        {cafes > 1 && !here && canSort && (
          <div className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-body text-text-primary">Want the closest one first?</p>
            <button
              type="button"
              onClick={locate}
              disabled={locating}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-primary px-4 text-body font-bold text-primary transition-colors hover:bg-primary/5 disabled:opacity-60"
            >
              <LocateFixed className="h-4 w-4" aria-hidden /> {locating ? 'Finding you…' : 'Use my location'}
            </button>
          </div>
        )}
        {locError && <p className="rounded-xl bg-warning/10 px-3 py-2 text-body text-text-primary">{locError}</p>}

        {isError && data === undefined && (
          <div className="rounded-2xl border border-border bg-card p-5 text-center">
            <p className="text-body text-text-secondary">We could not load the cafés. Check your connection.</p>
            <button type="button" onClick={() => refetch()} className="mt-2 min-h-[44px] px-3 text-body font-bold text-primary">
              Try again
            </button>
          </div>
        )}

        {data !== undefined && cafes === 0 && (
          <div className="rounded-2xl border border-border bg-card p-5 text-center">
            <p className="font-heading text-body-emphasis font-bold text-text-primary">
              {picked || !key ? 'Nothing to reserve right now' : 'We could not find that game'}
            </p>
            <p className="mt-1 text-body text-text-secondary">You can still book a normal slot at any café.</p>
            <Link href="/browse" className="btn-depth mt-3 inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-primary px-5 text-body font-bold text-white">
              See all cafés <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
        )}

        {data !== undefined && <CommunityInviteCard where="drops_list" />}

        <ul className="flex flex-col gap-3">
          {rows.map((d, i) => {
            const art = d.coverImageUrl || d.cafe.photo || dropArt(d);
            const soon = d.state === 'soon';
            // Game is out and the café has a normal booking page: tap goes there, no drop page in between.
            const normal = !!d.casual && !soon && !asking;
            const hours = d.cafe.openingTime && d.cafe.closingTime ? `Open ${clock(d.cafe.openingTime)} – ${clock(d.cafe.closingTime)}` : null;
            const nearest = i === pinnedCount && d.km != null && cafes > 1;
            return (
              <li key={d.id}>
                <Link
                  href={normal ? `/cafe/${d.cafe.slug || d.cafe.id}` : `/drops/${d.slug}`}
                  onClick={() => trackAction('drops_cafe_picked', { drop: d.slug, position: i + 1, km: d.km != null ? Math.round(d.km) : null, mode: normal ? 'normal' : 'reserve' }, d.cafe.id)}
                  className="group flex gap-3 rounded-2xl border border-border bg-card p-3 shadow-card transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <div className="relative h-24 w-24 flex-none overflow-hidden rounded-xl bg-gradient-to-br from-[#5B1A2A] to-[#D0463C] sm:h-28 sm:w-40">
                    {art && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={art} alt="" loading={i < 3 ? 'eager' : 'lazy'} className="h-full w-full object-cover" />
                    )}
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col">
                    {nearest && <p className="text-[11px] font-extrabold uppercase tracking-wide text-success">Nearest to you</p>}
                    <h2 className="truncate font-heading text-h3 font-bold leading-tight text-text-primary">{d.cafe.name}</h2>
                    <p className="flex items-center gap-1 truncate text-caption text-text-secondary">
                      <MapPin className="h-3.5 w-3.5 flex-none" aria-hidden />
                      <span className="truncate">{d.km != null ? `${kmText(d.km)} · ${d.cafe.city}` : d.cafe.address || d.cafe.city}</span>
                    </p>
                    <p className="mt-1 flex flex-wrap items-baseline gap-x-1.5 text-text-primary">
                      <span className="text-[11px] font-bold uppercase tracking-wide text-text-secondary">Starts from</span>
                      <span className="font-heading text-[22px] font-extrabold leading-none text-primary">{rupees(customerPrice(Math.round(d.pricePerHour)))}</span>
                      <span className="text-caption font-bold text-text-primary">/hr</span>
                      {cheapest === customerPrice(Math.round(d.pricePerHour)) && rows.length > 1 && (
                        <span className="rounded-full bg-success/15 px-2 py-0.5 text-[11px] font-extrabold text-success">Lowest price</span>
                      )}
                    </p>
                    <p className="text-caption text-text-secondary">
                      {!picked && <span className="font-semibold">{d.game} · </span>}
                      {d.playsOn ? d.playsOn : 'Per console, per hour'}
                    </p>
                    <div className="mt-auto flex items-center justify-between gap-2 pt-2">
                      <span className={`text-caption font-bold ${soon ? 'text-text-secondary' : normal || asking ? 'text-success' : 'text-error'}`}>
                        {soon ? 'Opens soon' : normal || asking ? hours ?? 'Open now' : d.seatsPerSlot ? `${d.seatsPerSlot} seats a night` : `${d.seatsLeft} seats left`}
                      </span>
                      <span className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-primary px-4 text-caption font-bold text-white transition-transform group-active:scale-95">
                        {soon ? 'Notify me' : normal || asking ? 'Book' : d.iHold ? 'Your seats' : 'Reserve'} <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                      </span>
                    </div>
                  </div>
                </Link>
                {normal && d.hasSpecial && (
                  <Link
                    href={`/drops/${d.slug}`}
                    onClick={() => trackAction('drops_special_tap', { drop: d.slug }, d.cafe.id)}
                    className="mt-1.5 flex min-h-[44px] items-center justify-between gap-2 rounded-xl border border-dashed border-primary/40 px-3.5 text-caption font-semibold text-text-primary hover:border-primary"
                  >
                    <span>Late night or early morning launch session? Reserve with a small fee</span>
                    <ArrowRight className="h-3.5 w-3.5 flex-none text-primary" aria-hidden />
                  </Link>
                )}
              </li>
            );
          })}
        </ul>

        <CampaignJoinStrip campaign="gta-6-booking-ad" where="drops_list_strip" />

        {cafes > 0 && (
          <p className="px-1 pb-4 text-caption text-text-secondary">
            {asking
              ? 'GTA 6 is in high demand, so we confirm your time with the café first (5 to 10 minutes). You pay in full after they say yes.'
              : casual
              ? special
                ? 'Times inside the café’s normal hours are paid in full when you book. Late-night and early-morning launch sessions are reserved with a small fee that comes off your bill at the café.'
                : 'Times are paid in full when you book.'
              : 'You pay 50% online in advance to hold the seat. It comes off your bill at the café.'}
          </p>
        )}
      </div>
    </CustomerShell>
  );
}
