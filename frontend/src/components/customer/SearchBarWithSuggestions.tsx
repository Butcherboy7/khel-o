'use client';

import { restOffScreen } from '@/lib/offScreen';
import { matchCity } from '@/lib/cityMatch';
import { useState, useRef, useEffect } from 'react';
import { Search, MapPin, Monitor, ChevronRight, X, Flame, Swords, Users } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { listCafes, listGameCafes, cafePath } from '@/lib/api/cafes';
import { matchGames, startsWords } from '@/lib/gameSearch';
import { GameResults } from '@/components/customer/GameResults';
import { FEATURED_CHALLENGE_SLUG } from '@/lib/challenge';
import { queryKeys } from '@/hooks/queries/keys';
import { useDebounce } from '@/hooks/useDebounce';
import { festiveSearch } from '@/lib/festive';
import type { CafeListItem } from '@/types';

interface SearchSuggestion {
  id: string;
  title: string;
  subtitle: string;
  type: 'city' | 'activity' | 'page';
  group?: string;
  filterValue?: string;
  href?: string;
}

/** Cafés shown in the dropdown before the rest are left to the grid below. */
const MAX_CAFE_SUGGESTIONS = 5;
// Extra words people type for an activity whose label doesn't contain them.
const ACTIVITY_SEARCH_ALIASES: Record<string, string> = {
  'pc-gaming': 'pc computer rig',
  console: 'ps5 ps4 playstation xbox switch',
  pool: '8 ball billiards',
};

/** Pages people type a name for: GTA 6, the challenge, the community. */
const PAGE_RESULTS: { id: string; group: string; title: string; subtitle: string; href: string; keywords: string }[] = [
  { id: 'gta6', group: 'Play', title: 'GTA 6 at a café', subtitle: 'Every café with GTA 6 · book a PS5 by the hour', href: '/gta6', keywords: 'gta gta6 6 rockstar ps5 playstation book play now cafe' },
  { id: 'valo2', group: 'Happening', title: 'VALO 2.0 · Valorant 5v5 challenge', subtitle: '16 & 17 Jan · XQZ Gachibowli · teams of 5 or solo · sign up', href: `/challenge/${FEATURED_CHALLENGE_SLUG}`, keywords: 'valorant valo 2.0 2 5v5 5 v 5 challenge xqz team solo event competition register sign up esports' },
  { id: 'challenge', group: 'Happening', title: 'Valorant 5v5 Champions', subtitle: 'Team NHK won · XQZ Hyderabad · 5 Dec', href: '/valorant', keywords: 'valorant 5v5 5 v 5 challenge xqz team event competition champions nhk code esports' },
  { id: 'community', group: 'Community', title: 'KHEL-O Community', subtitle: 'Join the group, vote, get first dibs', href: '/community', keywords: 'community whatsapp group join vote gamers' },
];

/** Shown in turn in the empty search bar so a visitor sees what lives here. */
const HINT_PHRASES = ['games', 'challenges', 'GTA 6', 'cafés', 'PS5 cafés', 'Valorant'];

function cafeArea(cafe: CafeListItem): string {
  return [cafe.addressLine2, cafe.city].filter(Boolean).join(', ');
}

interface SearchBarProps {
  value: string;
  onChange: (val: string) => void;
  onSelectCity: (city: string) => void;
  /** Activity key chosen from a suggestion. */
  onSelectTag: (activityKey: string) => void;
  cities: string[];
  /** Activities on offer (from /cafes/activities) — never a hardcoded list. */
  activities?: { key: string; label: string }[];
}

export function SearchBarWithSuggestions({ value, onChange, onSelectCity, onSelectTag, cities, activities = [] }: SearchBarProps) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const debouncedValue = useDebounce(value.trim(), 250);

  // Real cafés from the same search the grid uses, across every city, so a
  // name always finds its café whatever city or activity is picked.
  const cafeParams = { query: debouncedValue, limit: 20 };
  const { data: cafeResults } = useQuery({
    queryKey: queryKeys.cafes.list(cafeParams),
    queryFn: () => listCafes(cafeParams),
    enabled: debouncedValue.length > 0,
    staleTime: 60_000,
  });
  const cafeSuggestions: CafeListItem[] = value.trim()
    ? (cafeResults?.items ?? [])
        .filter((c) => startsWords(c.name, value) || startsWords(c.addressLine2 ?? '', value))
        // Name matches before area matches.
        .sort((a, b) => Number(startsWords(b.name, value)) - Number(startsWords(a.name, value)))
        .slice(0, MAX_CAFE_SUGGESTIONS)
    : [];
  // Which cafés list which game: tiny, loaded once, only when someone types.
  const { data: gameCafes } = useQuery({
    queryKey: queryKeys.cafes.games,
    queryFn: listGameCafes,
    enabled: value.trim().length > 0,
    staleTime: 300_000,
    retry: false,
  });
  const gameMatches = value.trim() ? matchGames(value, gameCafes ?? []) : [];
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const suggestions: SearchSuggestion[] = [];

  if (!value.trim()) {
    // Nothing typed yet: lead with what people are booking right now.
    const g = PAGE_RESULTS[0];
    suggestions.push({ id: `page-${g.id}`, group: g.group, title: g.title, subtitle: g.subtitle, type: 'page', href: g.href });
  }

  if (value.trim()) {
    const queryLower = value.toLowerCase();

    // City matches
    const cityHits = new Set<string>();
    cities.filter((c) => startsWords(c, value)).forEach((c) => {
      cityHits.add(c);
      suggestions.push({
        id: `city-${c}`,
        title: c,
        subtitle: 'City',
        type: 'city',
        filterValue: c,
      });
    });
    // Old names (Bangalore, Bombay, Madras) and spelling slips (Hydrabad) still find the city.
    const m = matchCity(value);
    if (m.kind !== 'none' && !cityHits.has(m.city) && cities.includes(m.city)) {
      suggestions.unshift({
        id: `city-${m.city}`,
        title: m.city,
        subtitle: m.kind === 'suggest' ? `Did you mean ${m.city}?` : `City (also called ${value.trim()})`,
        type: 'city',
        filterValue: m.city,
      });
    }

    // Pages: GTA 6, the challenge, the community
    [...festiveSearch(), ...PAGE_RESULTS].filter((pg) => startsWords(`${pg.title} ${pg.keywords}`, value)).forEach((pg) => {
      suggestions.push({ id: `page-${pg.id}`, group: pg.group, title: pg.title, subtitle: pg.subtitle, type: 'page', href: pg.href });
    });

    // Activity matches (PC, console, snooker, ...) — not everyone is here for a rig
    activities
      .filter((a) => startsWords(`${a.label} ${a.key} ${ACTIVITY_SEARCH_ALIASES[a.key] ?? ''}`, value))
      .forEach((a) => {
        suggestions.push({
          id: `activity-${a.key}`,
          title: a.label,
          subtitle: 'Activity',
          type: 'activity',
          filterValue: a.key,
        });
      });
  }

  const handleSelectSuggestion = (s: SearchSuggestion) => {
    if (s.type === 'page' && s.href) {
      setIsOpen(false);
      router.push(s.href);
      return;
    }
    if (s.type === 'city') {
      onSelectCity(s.title);
      onChange('');
    } else if (s.type === 'activity') {
      onSelectTag(s.filterValue ?? s.title);
      onChange('');
    }
    setIsOpen(false);
  };

  const openCafe = (cafe: CafeListItem) => {
    setIsOpen(false);
    router.push(cafePath(cafe));
  };

  const renderSuggestion = (s: SearchSuggestion) => (
    <button
              key={s.id}
              onClick={() => handleSelectSuggestion(s)}
              className="flex items-center gap-3 p-2 rounded-2xl hover:bg-surface text-left transition-colors"
            >
              <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center overflow-hidden rounded-xl bg-primary/10 text-primary">
                {s.id === 'page-gta6' ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src="/drops/gta6-square.jpg" alt="" className="h-full w-full object-cover" />
                ) : s.type === 'activity' ? <Monitor className="h-4 w-4" /> : s.type === 'page' ? (s.id === 'page-gta6' ? <Flame className="h-4 w-4" /> : s.id === 'page-challenge' ? <Swords className="h-4 w-4" /> : <Users className="h-4 w-4" />) : <MapPin className="h-4 w-4" />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-heading text-body font-semibold text-text-primary">{s.title}</div>
                <div className="text-caption text-text-secondary">{s.subtitle}</div>
              </div>
              {s.id === 'page-gta6' && <span className="flex-shrink-0 rounded-full bg-primary px-3 py-1.5 text-[12px] font-bold text-white">See cafés</span>}
            </button>
  );

  return (
    // Not `relative`: it sits inside the home page's search pill, and the
    // suggestions panel positions against that whole pill, not this input.
    <div ref={containerRef} className="flex-1 min-w-0">
      <div className="relative flex items-center">
        <Search className="pointer-events-none absolute left-0 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary" />
        <input
          type="text"
          enterKeyHint="search"
          data-site-search
          onKeyDown={(e) => {
            // The list is live while they type, so Go / Enter only has to put the keyboard away. Esc does the same.
            if (e.key === 'Escape' || e.key === 'Enter') { setIsOpen(false); e.currentTarget.blur(); }
          }}
          aria-label="Search cafés, cities, activities or games"
          value={value}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            setIsOpen(true);
          }}
          className="h-11 w-full bg-transparent pl-6 pr-7 text-body text-text-primary placeholder:text-text-secondary focus:outline-none"
        />
        {/* The rotating hint stands in for a placeholder. It is decoration: the
            input's aria-label already says what the field is for. */}
        {!value && (
          <span aria-hidden="true" className="pointer-events-none absolute left-6 right-0 top-1/2 flex -translate-y-1/2 items-center gap-1.5 overflow-hidden whitespace-nowrap text-body text-text-secondary/80">
            <span className="flex-none">Search</span>
            <span ref={restOffScreen} className="khelo-hint-rot relative h-[1.5em] min-w-0 flex-1 overflow-hidden font-semibold text-text-primary">
              {HINT_PHRASES.map((ph, i) => (
                <span key={ph} className="absolute left-0 top-0 leading-[1.5em]" style={{ animationDelay: `${i * 2.4}s` }}>
                  {ph}
                </span>
              ))}
            </span>
          </span>
        )}
        {value && (
          <button
            onClick={() => {
              onChange('');
              setIsOpen(false);
            }}
            aria-label="Clear search"
            className="absolute -right-1 top-1/2 flex h-11 w-9 -translate-y-1/2 items-center justify-center text-text-secondary hover:text-text-primary"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Dropdown — only when there's something to suggest. Search itself
          is already live against the café grid below, which owns the result
          count and the empty state. */}
      {isOpen && (cafeSuggestions.length > 0 || suggestions.length > 0 || gameMatches.length > 0) && (
        <div className="absolute top-[calc(100%+8px)] left-0 right-0 z-overlay rounded-3xl bg-card border border-border/80 shadow-overlay p-2 flex flex-col gap-0.5 max-h-[22rem] overflow-y-auto animate-in fade-in">
          {suggestions.filter((s) => s.type === 'page').map((s, i, arr) => (
            <div key={s.id}>
              {s.group && arr[i - 1]?.group !== s.group && <p className="px-2 pb-0.5 pt-1.5 text-[11px] font-bold uppercase tracking-wider text-text-secondary">{s.group}</p>}
              {renderSuggestion(s)}
            </div>
          ))}
          {gameMatches.length > 0 && <GameResults matches={gameMatches} showPage={false} onPick={() => setIsOpen(false)} />}
          {cafeSuggestions.length > 0 && <p className="px-2 pb-0.5 pt-1.5 text-[11px] font-bold uppercase tracking-wider text-text-secondary">Cafés</p>}
          {cafeSuggestions.map((cafe) => {
            const photo = cafe.photos?.[0]?.url;
            return (
              <div key={cafe.id} className="flex items-center gap-2 rounded-2xl p-2 transition-colors hover:bg-surface">
                <button type="button" onClick={() => openCafe(cafe)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                  <div className="h-11 w-11 flex-shrink-0 overflow-hidden rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                    {photo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={photo} alt="" className="h-full w-full object-cover" loading="lazy" />
                    ) : (
                      <MapPin className="h-4 w-4" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-heading text-body font-semibold text-text-primary truncate">{cafe.name}</div>
                    <div className="text-caption text-text-secondary truncate">{cafeArea(cafe)}</div>
                  </div>
                </button>
                {cafe.isLeadListing ? (
                  <span className="flex-shrink-0 rounded-full bg-surface px-2 py-0.5 text-[11px] font-bold text-text-secondary">Booking soon</span>
                ) : (
                  // Straight to the booking page: one tap from search to picking a time.
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      router.push(`/bookings/new?cafeId=${cafe.id}`);
                    }}
                    className="btn-depth flex min-h-[40px] flex-shrink-0 items-center rounded-full bg-primary px-3.5 text-[12px] font-bold text-white"
                  >
                    Book now
                  </button>
                )}
              </div>
            );
          })}
          {suggestions.filter((s) => s.type !== 'page').map(renderSuggestion)}
        </div>
      )}
    </div>
  );
}
