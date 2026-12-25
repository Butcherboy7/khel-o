'use client';


import { useCallback, useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter, usePathname } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { MapPin, Navigation, SlidersHorizontal, ChevronDown, ArrowUpDown } from 'lucide-react';
import { listCafes, listActivities } from '@/lib/api/cafes';
import { queryKeys } from '@/hooks/queries/keys';
import { useTaxonomy } from '@/lib/taxonomy';
import { fireAnalyticsEvent, trackAction } from '@/lib/api/analyticsEvents';
import { useSkippedCafes } from '@/lib/useSkippedCafes';
import { useDebounce } from '@/hooks/useDebounce';
import { calculateDistance, isCafeOpenNow, getCafeOpenStatus } from '@/lib/format';
import { ActivityIcon } from '@/components/icons/PlatformIcons';
import { SUPPORTED_CITIES } from '@/constants/cities';
import { canonicalCity, matchCity } from '@/lib/cityMatch';
import { SocialLinks } from '@/components/layout/SocialLinks';
import { CommunityButton } from '@/components/customer/CommunityInvite';
import { useAuthStore } from '@/store/authStore';
import { recordJoin } from '@/lib/communityJoin';
import { COMMUNITY_MEMBERS_FLOOR, COMMUNITY_URL } from '@/lib/challenge';
import { useLocationStore } from '@/store/locationStore';
import { CafeCard } from '@/components/customer/CafeCard';
import { cafePath } from '@/lib/api/cafes';
import { SearchBarWithSuggestions } from '@/components/customer/SearchBarWithSuggestions';
import { PageEnd } from '@/components/eggs/PageEnd';
import { useBackCloses } from '@/hooks/useDismiss';
import { HomeBannerRotator } from '@/components/customer/HomeBannerRotator';
import { SnowCap } from '@/components/layout/FestiveDecor';
import { HomeTabRow, ChallengesPanel, CommunityPanel, type HomeTab } from '@/components/customer/HomeTabs';
import { getThisWeek } from '@/lib/api/community';
import { MessageCircle } from 'lucide-react';
import {
  CafeFilterSheet,
  AMENITY_BUCKETS,
  cafeHasAmenityBucket,
  PRICE_MIN,
  PRICE_MAX,
  SORT_LABELS,
  type OpenStatusFilter,
  type DistanceFilter,
  type SortOption,
} from '@/components/customer/CafeFilterSheet';
import { SkeletonCafeGrid, ErrorState, EmptyState } from '@/components/ui';
import { SuggestCafeForm } from '@/components/gta6/SuggestCafeForm';
import type { ActivityFacet, CafeListItem, PaginatedResponse } from '@/types';


const KNOWN_CITIES = ['All Cities', ...SUPPORTED_CITIES];
/** Cards a phone shows before the "Show more" button. */
const PHONE_CARD_LIMIT = 8;
/** "Show more" stays open when they come back from a café. */
let openedAll = false;

// Coordinates mapping for accurate Indian city detection
const CITY_COORDINATES: Record<string, { lat: number; lng: number }> = {
  Hyderabad: { lat: 17.3850, lng: 78.4867 },
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.0760, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.2090 },
  Pune: { lat: 18.5204, lng: 73.8567 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Kolkata: { lat: 22.5726, lng: 88.3639 },
  Ahmedabad: { lat: 23.0225, lng: 72.5714 },
  Jaipur: { lat: 26.9124, lng: 75.7873 },
  Lucknow: { lat: 26.8467, lng: 80.9462 },
  Kochi: { lat: 9.9312, lng: 76.2673 },
  Visakhapatnam: { lat: 17.6868, lng: 83.2185 },
};

/** The nearest city we know, or null when the person is nowhere near one (never a made-up default). */
function findClosestCity(lat: number, lng: number): string | null {
  let closestCity: string | null = null;
  let minDistance = 1.6; // about 175 km; farther than that is not "in" any of these cities

  for (const [city, coords] of Object.entries(CITY_COORDINATES)) {
    const dist = Math.hypot(lat - coords.lat, lng - coords.lng);
    if (dist < minDistance) {
      minDistance = dist;
      closestCity = city;
    }
  }
  return closestCity;
}

interface ExploreClientProps {
  /** Unfiltered first page fetched server-side, so the raw HTML a crawler
      sees already contains real café listings instead of a loading skeleton.
      Only wired up as react-query initialData when the visitor's actual
      filters match this exact unfiltered query — see the guard below. */
  initialCafes?: PaginatedResponse<CafeListItem>;
  /** Activities for "all cities", fetched server-side so the chips row is in
      the first paint instead of popping in above the grid. */
  initialActivities?: ActivityFacet[];
  /** Secondary homepage content, rendered below the café grid. */
  children?: React.ReactNode;
}

export function ExploreClient({ initialCafes, initialActivities, children }: ExploreClientProps) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  const {
    selectedCity: persistedCity,
    setSelectedCity: setPersistedCity,
    setUserCoords,
    isPreciseLocation,
    userLat,
    userLng,
    clearLocation,
  } = useLocationStore();

  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const [searchQuery, setSearchQuery] = useState('');
  // Cafés | Drops | Challenges | Community. Kept in the URL (?tab=) so a link
  // or a refresh lands on the same tab; the café list is the default.
  const [tab, setTabState] = useState<HomeTab>('cafes');
  useEffect(() => {
    const t = searchParams.get('tab');
    if (t === 'challenges' || t === 'community') setTabState(t);
  }, [searchParams]);
  const setTab = (t: HomeTab) => {
    setTabState(t);
    const params = new URLSearchParams(window.location.search);
    if (t === 'cafes') params.delete('tab');
    else params.set('tab', t);
    const qs = params.toString();
    window.history.replaceState(null, '', qs ? `${pathname}?${qs}` : pathname);
  };
  // Tapping Home while already here (and at the top) returns to the café list.
  useEffect(() => {
    const home = () => setTabState('cafes');
    window.addEventListener('khelo:home', home);
    return () => window.removeEventListener('khelo:home', home);
  }, []);
  const { data: weekData } = useQuery({ queryKey: ['community-week', isAuthenticated], queryFn: getThisWeek, staleTime: 60_000, retry: false });
  const [selectedCity, setSelectedCity] = useState(persistedCity || 'All Cities');
  // "Did you mean Hyderabad?" after a spelling slip in the address or search.
  const [cityHint, setCityHint] = useState<string | null>(null);
  const [locateError, setLocateError] = useState('');
  // Activity key from /cafes/activities ('pc-gaming', 'console', 'snooker',
  // ...). The list is data-driven, so a new activity needs no code here.
  const [activity, setActivityRaw] = useState<string | null>(null);
  // Taxonomy style key ("pool.american") — only offered for activities that
  // genuinely have physically different styles (pool, console, VR, ...).
  const [style, setStyle] = useState<string | null>(null);
  const setActivity = (key: string | null) => {
    setActivityRaw(key);
    setStyle(null);
  };
  const [openStatus, setOpenStatus] = useState<OpenStatusFilter>('any');
  const [sortBy, setSortBy] = useState<SortOption>('recommended');
  const [isLocating, setIsLocating] = useState(false);
  const [showCityDropdown, setShowCityDropdown] = useState(false);
  const [showSortDropdown, setShowSortDropdown] = useState(false);
  const [showAllOnPhone, setShowAllOnPhone] = useState(openedAll);
  const [isFilterSheetOpen, setIsFilterSheetOpen] = useState(false);
  const [distance, setDistance] = useState<DistanceFilter>('any');
  const [priceRange, setPriceRange] = useState<[number, number]>([PRICE_MIN, PRICE_MAX]);
  const [selectedAmenities, setSelectedAmenities] = useState<string[]>([]);

  const dropdownRef = useRef<HTMLDivElement>(null);
  const sortRef = useRef<HTMLDivElement>(null);
  const cafesGridRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<number>(0);

  const debouncedQuery = useDebounce(searchQuery, 300);

  // ?activity=console from the Explore tab opens the list on that game.
  useEffect(() => {
    const a = searchParams.get('activity');
    if (a) setActivity(a);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  useEffect(() => {
    const cityParam = searchParams.get('city');
    if (!cityParam) return;
    const m = matchCity(cityParam);
    if (m.kind === 'match' && KNOWN_CITIES.includes(m.city)) {
      setSelectedCity(m.city);
      setPersistedCity(m.city);
    } else if (m.kind === 'suggest') {
      setCityHint(m.city);
    }
  }, [searchParams, setPersistedCity]);

  // Which city to start in, in this order: the city on the account, the device location (only if the person
  // already allowed it, we never trigger the permission pop-up here), otherwise we ask. Done once per device.
  const user = useAuthStore((s) => s.user);
  useEffect(() => {
    if (persistedCity !== 'All Cities' || searchParams.get('city')) return;
    let done = false;
    try { done = localStorage.getItem('khelo.city.auto') === '1'; } catch { /* private window */ }
    if (done) return;
    const mine = canonicalCity(user?.city);
    const finish = () => { try { localStorage.setItem('khelo.city.auto', '1'); } catch { /* ignore */ } };
    if (mine && KNOWN_CITIES.includes(mine)) {
      setSelectedCity(mine);
      setPersistedCity(mine);
      finish();
      return;
    }
    if (!navigator.permissions?.query || !navigator.geolocation) return;
    navigator.permissions.query({ name: 'geolocation' }).then((p) => {
      if (p.state !== 'granted') return;
      navigator.geolocation.getCurrentPosition((pos) => {
        const c = findClosestCity(pos.coords.latitude, pos.coords.longitude);
        if (c) { setUserCoords(pos.coords.latitude, pos.coords.longitude); setSelectedCity(c); setPersistedCity(c, { precise: true }); finish(); }
      }, () => undefined, { timeout: 4000 });
    }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.city, persistedCity]);

  const handleCityChange = (city: string, precise: boolean = false) => {
    setSelectedCity(city);
    setPersistedCity(city, { precise });
    const params = new URLSearchParams(searchParams.toString());
    if (city && city !== 'All Cities') {
      params.set('city', city);
    } else {
      params.delete('city');
    }
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  useEffect(() => {
    const handleScroll = () => {
      scrollRef.current = window.scrollY;
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    const savedPos = sessionStorage.getItem('explore_scroll_pos');
    if (savedPos) {
      const pos = parseInt(savedPos, 10);
      if (!isNaN(pos) && pos > 0) {
        setTimeout(() => {
          window.scrollTo({ top: pos, behavior: 'auto' });
        }, 50);
      }
    }
  }, []);

  useEffect(() => {
    return () => {
      sessionStorage.setItem('explore_scroll_pos', String(scrollRef.current));
    };
  }, []);

  // Back, Esc or a tap anywhere else closes the two floating panels.
  const closePanels = useCallback(() => { setShowCityDropdown(false); setShowSortDropdown(false); }, []);
  const panelOpen = showCityDropdown || showSortDropdown;
  useBackCloses(panelOpen, closePanels);
  useEffect(() => {
    if (!panelOpen) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') closePanels(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [panelOpen, closePanels]);
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowCityDropdown(false);
      }
      if (sortRef.current && !sortRef.current.contains(event.target as Node)) {
        setShowSortDropdown(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Auto detect user location using Geolocation API + distance lookup
  const handleDetectLocation = () => {
    if (!navigator.geolocation) return;
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsLocating(false);
        const { latitude, longitude } = pos.coords;
        setUserCoords(latitude, longitude);
        // For area analytics. The server turns this into a neighbourhood
        // name and stores only that; coordinates are rounded (~100 m) anyway.
        fireAnalyticsEvent('location_shared', {
          metadata: { lat: Math.round(latitude * 1000) / 1000, lng: Math.round(longitude * 1000) / 1000 },
        });
        const detected = findClosestCity(latitude, longitude);
        if (detected) {
          setLocateError('');
          handleCityChange(detected, true);
        } else {
          setLocateError('We are not in your area yet. Pick a city to look around.');
          setShowCityDropdown(true);
        }
      },
      () => {
        setIsLocating(false);
        setLocateError('We could not get your location. Pick your city instead.');
        setShowCityDropdown(true);
      },
      { timeout: 5000 }
    );
  };

  const effectiveCity = selectedCity === 'All Cities' ? undefined : selectedCity;

  // Price range is sent straight through to the café list endpoint, which
  // already accepts minPrice/maxPrice (see backend/app/api/v1/cafes.py) —
  // no invented backend capability, just wiring up what's already there.
  // The slider's max end is "500+" (no ceiling), so a max still at PRICE_MAX
  // means "no upper bound" rather than a literal ₹500 cutoff.
  const minPrice = priceRange[0] > PRICE_MIN ? priceRange[0] : undefined;
  const maxPrice = priceRange[1] < PRICE_MAX ? priceRange[1] : undefined;

  // initialData only applies when the visitor's current filters exactly match
  // the unfiltered query fetched server-side — otherwise it would seed a
  // filtered/searched view with the wrong (unfiltered) café list.
  const matchesServerFetchedDefault =
    !effectiveCity && !debouncedQuery && minPrice === undefined && maxPrice === undefined;

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: queryKeys.cafes.list({
      query: debouncedQuery || undefined,
      city: effectiveCity,
      minPrice,
      maxPrice,
      activity: activity || undefined,
      style: style || undefined,
      waiting: debouncedQuery ? undefined : false,
      limit: 30,
    }),
    queryFn: () =>
      listCafes({
        query: debouncedQuery || undefined,
        city: effectiveCity,
        minPrice,
        maxPrice,
        activity: activity || undefined,
        style: style || undefined,
        waiting: debouncedQuery ? undefined : false,
        limit: 30,
      }),
    staleTime: 30_000,
    initialData: matchesServerFetchedDefault && !activity && !style ? initialCafes : undefined,
  });

  // What can be played in the selected city — only these become chips.
  const { data: activities = [] } = useQuery({
    queryKey: ['cafes', 'activities', effectiveCity ?? null],
    queryFn: () => listActivities(effectiveCity),
    staleTime: 5 * 60_000,
    initialData: effectiveCity ? undefined : initialActivities,
    // Switching city keeps the old chips until the new ones arrive, so the
    // row never collapses and shifts the grid.
    placeholderData: (previous) => previous,
  });

  // Style chips: only for an activity whose taxonomy has styles, and only
  // those a café in this city actually offers (so no dead-end choices).
  const { data: taxonomy } = useTaxonomy();
  const styleDefs = taxonomy?.activities.find((a) => a.key === activity)?.styles ?? [];
  const { data: styleSource } = useQuery({
    queryKey: ['cafes', 'style-options', activity, effectiveCity ?? null],
    queryFn: () => listCafes({ city: effectiveCity, activity: activity || undefined, limit: 50 }),
    enabled: !!activity && styleDefs.length > 0,
    staleTime: 5 * 60_000,
  });
  const offeredStyles = new Set((styleSource?.items ?? []).flatMap((c) => c.styles ?? []));
  const styleOptions = styleDefs.filter((s) => offeredStyles.has(s.key));

  // Switching city can leave a selected activity that city doesn't offer.
  useEffect(() => {
    if (activity && activities.length > 0 && !activities.some((a) => a.key === activity)) {
      setActivity(null);
    }
  }, [activities, activity]);

  const cafes = data?.items || [];
  const { watch: watchCafe, opened: cafeOpened } = useSkippedCafes('explore');
  // A chip or control the person used (not one set from the URL or by Clear all).
  const filterApplied = (type: string, value: unknown) =>
    fireAnalyticsEvent('filter_applied', { metadata: { type, value: value == null ? null : String(value).slice(0, 40) } });

  // Fire once per completed search, not on every render — the dependency
  // array is exactly the search inputs that feed the useQuery above plus
  // the resulting `data`, so a re-render caused by unrelated state (e.g.
  // opening the sort dropdown) won't re-fire this.
  useEffect(() => {
    if (isLoading || !data) return;
    fireAnalyticsEvent('search_performed', {
      metadata: {
        city: effectiveCity ?? null,
        activity: activity ?? null,
        minPrice: minPrice ?? null,
        maxPrice: maxPrice ?? null,
        queryText: debouncedQuery || null,
        resultCount: data.items?.length ?? 0,
        // What was switched on alongside the search, so a zero-result search can be read in context.
        filters: {
          style: style ?? null,
          sort: sortBy !== 'recommended' ? sortBy : null,
          distance: distance !== 'any' ? distance : null,
          openNow: openStatus === 'open_now' || null,
          amenities: selectedAmenities.length || null,
        },
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveCity, debouncedQuery, minPrice, maxPrice, activity, data]);

  const hasLocation = userLat != null && userLng != null;
  const distanceOf = (cafe: CafeListItem): number =>
    hasLocation && cafe.latitude != null && cafe.longitude != null
      ? calculateDistance(userLat!, userLng!, cafe.latitude, cafe.longitude)
      : Infinity;

  // Activity filtering happens server-side (the `activity` param above);
  // the rest narrows the returned page client-side.
  const filteredCafes = cafes.filter((cafe) => {
    if (openStatus === 'open_now' && !isCafeOpenNow(cafe.openingTime, cafe.closingTime)) {
      return false;
    }

    if (openStatus === 'opening_soon' && getCafeOpenStatus(cafe.openingTime, cafe.closingTime) !== 'opening_soon') {
      return false;
    }

    if (distance !== 'any' && distanceOf(cafe) > distance) {
      return false;
    }

    if (selectedAmenities.length > 0) {
      const matchesAny = AMENITY_BUCKETS.some(
        (bucket) => selectedAmenities.includes(bucket.id) && cafeHasAmenityBucket(cafe, bucket)
      );
      if (!matchesAny) return false;
    }

    return true;
  });

  const sortedCafes = [...filteredCafes];
  if (sortBy === 'rating') {
    sortedCafes.sort((a, b) => b.averageRating - a.averageRating);
  } else if (sortBy === 'price') {
    sortedCafes.sort((a, b) => (a.startingPrice ?? Infinity) - (b.startingPrice ?? Infinity));
  } else if (sortBy === 'distance') {
    sortedCafes.sort((a, b) => distanceOf(a) - distanceOf(b));
  }

  // Booking soon cafés with no photo yet stay off the main grid (a card with only a placeholder looks
  // unfinished). They wait in a "Show more" list grouped by city, and join the grid once a photo is added.
  // A search shows everything so a café someone types is never hidden.
  // The server leaves them out of the main list (waiting=false) and serves them here, by city, 50 at a time.
  const [waitPage, setWaitPage] = useState(1);
  const [waitAcc, setWaitAcc] = useState<CafeListItem[]>([]);
  const waitKey = `${effectiveCity ?? ''}|${activity ?? ''}|${style ?? ''}`;
  const { data: waitData } = useQuery({
    queryKey: ['cafes', 'waiting', waitKey, waitPage],
    queryFn: () => listCafes({ city: effectiveCity, activity: activity || undefined, style: style || undefined, waiting: true, page: waitPage, limit: 50 }),
    enabled: !debouncedQuery,
    staleTime: 60_000,
  });
  useEffect(() => { setWaitPage(1); setWaitAcc([]); }, [waitKey]);
  useEffect(() => {
    if (!waitData) return;
    setWaitAcc((prev) => {
      const seen = new Set(prev.map((c) => c.id));
      return [...prev, ...waitData.items.filter((c) => !seen.has(c.id))];
    });
  }, [waitData]);
  const waitTotal = waitData?.total ?? 0;
  const pendingCafes = debouncedQuery ? [] : waitAcc;
  const gridCafes = sortedCafes;
  const pendingByCity = pendingCafes.reduce<Record<string, CafeListItem[]>>((acc, c) => {
    (acc[c.city] ||= []).push(c);
    return acc;
  }, {});

  // A filter that cannot return anything should not be on screen (22
  // researched cafés carry no confirmed hours or prices yet).
  const facets = {
    openNow: cafes.some((c) => c.openingTime != null && c.closingTime != null),
    price: cafes.some((c) => c.startingPrice != null),
  };

  // Cities that actually have something to show, so the picker never offers a
  // city that returns an empty grid.
  const citiesWithResults = Array.from(new Set(cafes.map((c) => c.city))).filter((city) =>
    SUPPORTED_CITIES.includes(city)
  );
  const selectableCities = ['All Cities', ...(citiesWithResults.length > 0 ? citiesWithResults : SUPPORTED_CITIES)];

  const hasActiveFilters =
    activity !== null ||
    openStatus !== 'any' ||
    distance !== 'any' ||
    Boolean(searchQuery) ||
    selectedCity !== 'All Cities' ||
    minPrice !== undefined ||
    maxPrice !== undefined ||
    selectedAmenities.length > 0;

  const handleResetFilters = () => {
    setSearchQuery('');
    handleCityChange('All Cities');
    setActivity(null);
    setOpenStatus('any');
    setDistance('any');
    setPriceRange([PRICE_MIN, PRICE_MAX]);
    setSelectedAmenities([]);
    clearLocation();
  };

  const handleClearAdvancedFilters = () => {
    setDistance('any');
    setOpenStatus('any');
    setPriceRange([PRICE_MIN, PRICE_MAX]);
    setSelectedAmenities([]);
    setActivity(null);
  };

  const advancedFilterCount =
    (distance !== 'any' ? 1 : 0) +
    (openStatus === 'open_now' ? 1 : 0) +
    (minPrice !== undefined || maxPrice !== undefined ? 1 : 0) +
    selectedAmenities.length +
    (activity ? 1 : 0);

  const cityDropdownPanel = showCityDropdown && (
    <div className="absolute top-10 left-0 z-50 w-52 rounded-2xl bg-card border border-border/80 shadow-overlay p-2 flex flex-col gap-1 animate-in fade-in">
      {selectableCities.map((city) => (
        <button
          key={city}
          onClick={() => {
            handleCityChange(city);
            fireAnalyticsEvent('city_selected', { metadata: { city } });
            setShowCityDropdown(false);
          }}
          className={`p-2.5 rounded-xl text-caption font-semibold text-left transition-colors flex items-center justify-between ${
            selectedCity === city
              ? 'bg-primary/10 text-primary font-bold'
              : 'text-text-primary hover:bg-surface'
          }`}
        >
          <span>{city}</span>
          {selectedCity === city && <span>✓</span>}
        </button>
      ))}
      <button
        onClick={() => {
          handleDetectLocation();
          setShowCityDropdown(false);
        }}
        disabled={isLocating}
        className="flex items-center gap-1.5 p-2.5 rounded-xl text-caption font-semibold text-left text-primary hover:bg-primary/5 transition-colors border-t border-border/60 mt-1 pt-2.5"
      >
        <Navigation className={`h-3.5 w-3.5 ${isLocating ? 'animate-spin' : ''}`} />
        <span>{isLocating ? 'Detecting…' : 'Use exact location'}</span>
      </button>
    </div>
  );

  const sortDropdownPanel = showSortDropdown && (
    <div className="absolute top-10 right-0 z-50 w-44 rounded-2xl bg-card border border-border/80 shadow-overlay p-2 flex flex-col gap-1 animate-in fade-in">
      {(Object.keys(SORT_LABELS) as SortOption[]).map((option) => (
        <button
          key={option}
          onClick={() => {
            setSortBy(option);
            setShowSortDropdown(false);
          }}
          className={`p-2.5 rounded-xl text-caption font-semibold text-left transition-colors flex items-center justify-between ${
            sortBy === option
              ? 'bg-primary/10 text-primary font-bold'
              : 'text-text-primary hover:bg-surface'
          }`}
        >
          <span>{SORT_LABELS[option]}</span>
          {sortBy === option && <span>✓</span>}
        </button>
      ))}
    </div>
  );

  const filterSheet = (
    <CafeFilterSheet
      isOpen={isFilterSheetOpen}
      onClose={() => setIsFilterSheetOpen(false)}
      hasLocation={hasLocation}
      onRequestLocation={handleDetectLocation}
      distance={distance}
      onDistanceChange={(d) => { filterApplied('distance', d); setDistance(d); }}
      openNow={openStatus === 'open_now'}
      onOpenNowChange={(on) => { filterApplied('open_now', on); setOpenStatus(on ? 'open_now' : 'any'); }}
      showOpenNow={facets.openNow}
      sortBy={sortBy}
      onSortChange={(v) => { filterApplied('sort', v); setSortBy(v); }}
      priceRange={priceRange}
      onPriceRangeChange={setPriceRange}
      selectedAmenities={selectedAmenities}
      onAmenitiesChange={(a) => { filterApplied('amenities', a.join(',')); setSelectedAmenities(a); }}
      activities={activities}
      activity={activity}
      onActivityChange={(a) => { filterApplied('activity', a); setActivity(a); }}
      styleOptions={styleOptions}
      style={style}
      onStyleChange={(s) => { filterApplied('style', s); setStyle(s); }}
      resultCount={sortedCafes.length}
      hasAdvancedFilters={advancedFilterCount > 0}
      showPrice={facets.price}
      onClearAll={handleClearAdvancedFilters}
    />
  );

  const styleRow = activity && styleOptions.length > 0 && (
    <nav aria-label="Type" className="flex gap-2 overflow-x-auto scrollbar-hide px-4 md:px-0 -mt-1">
      {[{ key: null, label: 'Any type' } as { key: string | null; label: string }, ...styleOptions].map(({ key, label }) => (
        <button
          key={key ?? 'any'}
          type="button"
          onClick={() => { filterApplied('style', key); setStyle(key); }}
          aria-pressed={style === key}
          className={`flex-shrink-0 whitespace-nowrap rounded-full border px-3 min-h-[36px] text-caption font-semibold transition-colors ${
            style === key
              ? 'border-primary bg-primary/10 text-primary'
              : 'border-border bg-card text-text-secondary hover:bg-surface'
          }`}
        >
          {label}
        </button>
      ))}
    </nav>
  );

  const locationLabel =
    selectedCity === 'All Cities'
      ? 'All cities'
      : isPreciseLocation
        ? `Near you · ${selectedCity}`
        : selectedCity;

  const resultCount = sortedCafes.length;
  const placeWord = resultCount === 1 ? 'place' : 'places';
  const cityLabel = selectedCity === 'All Cities' ? 'all cities' : selectedCity;

  return (
    <div className="flex flex-col gap-3.5 max-w-wide mx-auto">
      {/* The one visible h1: names KHEL-O and says what it is in a single short line, so people and
          search engines read the same brand. The longer "What is KHEL-O?" explanation sits under the
          café list (HomeSections). Kept small so search and the café grid stay on the first screen. */}
      <h1 className="-mb-1 font-heading text-[13px] font-semibold leading-tight text-text-secondary text-balance">
        <span className="text-primary-dark">KHEL-O</span>: discover gaming cafés and pre‑book them, just like BookMyShow
      </h1>

      {/* One bar: where (city), what (search), and how (filters). */}
      <div className="relative flex h-[52px] items-center gap-2.5 rounded-full border border-border bg-card pl-3.5 pr-1.5 shadow-card focus-within:border-primary">
        <SnowCap className="-top-[7px] right-[26px] w-[42%] md:w-[24%]" />
        <div className="relative flex-shrink-0" ref={dropdownRef}>
          <button
            type="button"
            onClick={() => setShowCityDropdown(!showCityDropdown)}
            className="flex items-center gap-1 text-caption font-bold text-text-primary min-h-[40px] max-w-[132px]"
            aria-haspopup="listbox"
            aria-expanded={showCityDropdown}
            aria-label={`Location: ${locationLabel}`}
          >
            {isPreciseLocation ? (
              <Navigation className="h-4 w-4 flex-shrink-0 text-primary" />
            ) : (
              <MapPin className="h-4 w-4 flex-shrink-0 text-primary" />
            )}
            <span className="truncate">{selectedCity === 'All Cities' ? 'All cities' : selectedCity}</span>
            <ChevronDown className="h-3.5 w-3.5 flex-shrink-0 text-text-secondary" />
          </button>
          {cityDropdownPanel}
        </div>
        <span aria-hidden="true" className="h-6 w-px flex-shrink-0 bg-border" />
        <SearchBarWithSuggestions
          value={searchQuery}
          onChange={(v) => {
            setSearchQuery(v);
            if (v && tab !== 'cafes') setTab('cafes');
          }}
          onSelectCity={setSelectedCity}
          onSelectTag={(a) => { filterApplied('activity', a); setActivity(a); }}
          cities={SUPPORTED_CITIES}
          activities={activities}
        />
        <button
          type="button"
          onClick={() => setIsFilterSheetOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={isFilterSheetOpen}
          aria-label={advancedFilterCount > 0 ? `Filters, ${advancedFilterCount} on` : 'Filters'}
          className="relative flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-secondary text-white transition-transform active:scale-95"
        >
          <SlidersHorizontal className="h-4 w-4" />
          {advancedFilterCount > 0 && (
            <span className="absolute -top-1 -right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-card bg-primary px-1 text-[11px] font-bold">
              {advancedFilterCount}
            </span>
          )}
        </button>
      </div>

      {(() => {
        // Typing a city in the search box: offer it, or say what we think they meant.
        const m = matchCity(debouncedQuery);
        const hint = cityHint ?? (m.kind === 'suggest' ? m.city : null);
        const direct = m.kind === 'match' && m.via === 'alias' && m.city !== selectedCity ? m.city : null;
        const text = locateError || (direct ? `Looking for ${direct}?` : hint ? `Did you mean ${hint}?` : '');
        const target = direct ?? hint;
        if (!text) return null;
        return (
          <p role="status" className="mx-4 mb-2 flex flex-wrap items-center gap-2 text-caption font-semibold text-text-secondary md:mx-0">
            {text}
            {target && (
              <button type="button" onClick={() => { handleCityChange(target); setSearchQuery(''); setCityHint(null); }} className="inline-flex min-h-[36px] items-center rounded-full bg-primary px-3 font-bold text-white">
                Show {target}
              </button>
            )}
            {locateError && <button type="button" onClick={() => setLocateError('')} className="min-h-[36px] px-2 font-bold text-primary">Dismiss</button>}
          </p>
        );
      })()}

      <HomeTabRow
        tab={tab}
        onTab={setTab}
        joinPill={
          <a
            href={COMMUNITY_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => recordJoin('home_pill')}
            className="mb-1.5 hidden flex-none items-center gap-2 rounded-full border border-border bg-card py-1 pl-3 pr-1 text-caption font-bold text-text-primary md:inline-flex"
          >
            {weekData && weekData.members >= 10 ? `${Math.max(weekData.members, COMMUNITY_MEMBERS_FLOOR)}${weekData.members <= COMMUNITY_MEMBERS_FLOOR ? '+' : ''} gamers in the community` : 'Join the community'}
            <span className="inline-flex items-center gap-1 rounded-full bg-[#25D366] px-3 py-1 text-[#06210F]">
              <MessageCircle className="h-3.5 w-3.5" aria-hidden /> Join
            </span>
          </a>
        }
      />
      {tab === 'cafes' && <HomeBannerRotator />}
      {tab === 'cafes' && styleRow}
      {filterSheet}

      <div id="home-panel" role="tabpanel" aria-labelledby={`home-tab-${tab}`} className={tab === 'cafes' ? 'contents' : undefined}>
      {tab === 'challenges' && <ChallengesPanel />}
      {tab === 'community' && <CommunityPanel />}
      {tab === 'cafes' && (<>

      <div className="flex items-center justify-between gap-2 -mb-1">
        <p className="text-caption font-semibold text-text-secondary truncate" aria-live="polite">
          {isLoading ? 'Finding places…' : `${resultCount} ${placeWord} in ${cityLabel}`}
          {/* The city is where you are, not a filter to "clear". */}
          {(activity !== null || advancedFilterCount > 0 || Boolean(searchQuery)) && !isLoading && (
            <>
              {' · '}
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setActivity(null);
                  handleClearAdvancedFilters();
                }}
                className="font-bold text-primary hover:underline"
              >
                Clear
              </button>
            </>
          )}
        </p>
        <div className="relative flex-shrink-0" ref={sortRef}>
          <button
            type="button"
            onClick={() => setShowSortDropdown(!showSortDropdown)}
            className="flex items-center gap-1 text-caption font-bold text-text-primary min-h-[36px] pl-2"
            aria-haspopup="listbox"
            aria-expanded={showSortDropdown}
            aria-label={`Sort: ${SORT_LABELS[sortBy]}`}
          >
            <ArrowUpDown className="h-3.5 w-3.5 text-text-secondary" />
            <span>{SORT_LABELS[sortBy]}</span>
            <ChevronDown className="h-3 w-3 text-text-secondary" />
          </button>
          {sortDropdownPanel}
        </div>
      </div>

      {/* Gaming Cafés Grid — one honest list. No fake "featured"/"recommended"
          curation layers: with a handful of cafés live right now, splitting
          the same list into multiple sections just repeats the same cards
          under different labels. Real signals (rating, active-promo badge)
          already surface per-card from real data. */}
      <section className={isLoading ? 'min-h-[350px]' : undefined} ref={cafesGridRef}>
        {isLoading && <SkeletonCafeGrid count={6} />}

        {isError && (
          <ErrorState
            title="Unable to load gaming cafés"
            message={(error as Error)?.message || 'Failed to fetch cafés. Please check your connection.'}
            onRetry={() => refetch()}
          />
        )}

        {!isLoading && !isError && sortedCafes.length === 0 && (
          <div className="flex flex-col gap-4">
            <EmptyState
              title="No gaming cafés found"
              description={`No places match${searchQuery ? ` "${searchQuery}"` : ''} in ${selectedCity === 'All Cities' ? 'any city' : selectedCity} yet. Try a different search, or tell us the place and we'll try to bring it on.`}
              actionLabel="Clear All Filters"
              onAction={handleResetFilters}
            />
            {/* Never a dead end: a café we don't list yet goes to the suggestions inbox. */}
            <div className="mx-auto w-full max-w-md rounded-2xl border border-border bg-card p-4">
              <p className="mb-3 text-body font-semibold text-text-primary">Know a café we should add?</p>
              <SuggestCafeForm
                source="explore-empty"
                cafe={searchQuery || undefined}
                place={selectedCity === 'All Cities' ? undefined : selectedCity}
              />
            </div>
          </div>
        )}

        {/* Caps at 5 columns on purpose. The container keeps widening past
            1280px, so a 5th column absorbs some of it while each card still
            gets ~270-300px — wider than the 279px it had at 1200px/4-col. A
            6th column would take cards down to ~245px, which starts
            truncating café names and city labels. */}
        {/* Card names are h3s; this keeps the heading outline h1 → h2 → h3. */}
        <h2 className="sr-only">Places to play</h2>
        {!isLoading && !isError && gridCafes.length > 0 && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {gridCafes.map((cafe, i) => (
              // On a phone the list is a long scroll; past the first few cards
              // the rest wait behind one button. Wider screens show everything.
              <div
                key={cafe.id}
                ref={watchCafe(cafe.id)}
                // Opening a card removes it from "skipped" and tells the café page where they came from.
                onClickCapture={() => {
                  cafeOpened(cafe.id);
                  try { sessionStorage.setItem('khelo-cafe-source', debouncedQuery ? 'search' : 'list'); } catch {}
                }}
                className={!showAllOnPhone && i >= PHONE_CARD_LIMIT ? 'hidden sm:block sm:h-full' : 'h-full'}
              >
                <CafeCard cafe={cafe} priority={i === 0} />
              </div>
            ))}
          </div>
        )}
        {!isLoading && !isError && !showAllOnPhone && gridCafes.length > PHONE_CARD_LIMIT && (
          <button
            type="button"
            onClick={() => { openedAll = true; setShowAllOnPhone(true); }}
            className="mt-3 min-h-[44px] w-full rounded-xl border border-border bg-card text-caption font-semibold text-text-primary sm:hidden"
          >
            Show {gridCafes.length - PHONE_CARD_LIMIT} more
          </button>
        )}
        {!isLoading && !isError && pendingCafes.length > 0 && (
          // A closed <details> keeps every link in the HTML for search engines.
          <details open={gridCafes.length === 0} className="group mt-4 rounded-2xl border border-border bg-card">
            <summary className="flex min-h-[48px] cursor-pointer list-none items-center justify-between gap-3 px-4 text-body font-semibold text-text-primary [&::-webkit-details-marker]:hidden">
              <span>More cafés coming soon <span className="text-text-secondary">({waitTotal || pendingCafes.length})</span></span>
              <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <div className="flex flex-col gap-4 px-4 pb-4">
              <p className="text-caption text-text-secondary">We list these from research. Photos and booking are coming. Vote for one, or ask us to check a slot.</p>
              {Object.entries(pendingByCity).map(([city, list]) => (
                <div key={city}>
                  <h3 className="mb-1 text-caption font-bold uppercase tracking-wide text-text-secondary">{city} · {list.length}</h3>
                  <ul className="divide-y divide-border">
                    {list.map((c) => (
                      <li key={c.id}>
                        <Link href={cafePath(c)} className="flex min-h-[44px] items-center justify-between gap-3 py-2 text-body text-text-primary">
                          <span className="min-w-0 truncate font-semibold">{c.name}{c.addressLine2 ? <span className="font-normal text-text-secondary"> · {c.addressLine2}</span> : null}</span>
                          <span className="flex-none rounded-full bg-surface px-2 py-0.5 text-[11px] font-bold text-text-secondary">Booking soon</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {pendingCafes.length < waitTotal && (
                <button type="button" onClick={() => setWaitPage((p) => p + 1)} className="min-h-[44px] rounded-xl border border-border bg-card text-caption font-semibold text-text-primary">
                  Show {Math.min(50, waitTotal - pendingCafes.length)} more
                </button>
              )}
            </div>
          </details>
        )}
      </section>

      </>)}
      </div>

      {!isAuthenticated && tab === 'cafes' && (
        <p className="text-center text-caption text-text-secondary -mt-2">
          <Link href={`/login?redirect=${encodeURIComponent(pathname)}`} className="font-semibold text-primary-dark hover:underline">
            Log in
          </Link>{' '}
          to book a slot and track your bookings.
        </p>
      )}

      {children}

      {/* Legal footer — the social row sits above the policy links and is
          separated by more space than the links give each other, so the two
          read as distinct groups rather than one long wrapped line. */}
      {/* pb-24 on phones: the fixed bottom tab bar used to sit on top of the copyright line. */}
      <footer className="flex flex-col items-center gap-5 border-t border-border/60 pt-6 pb-24 sm:pb-4">
        <CommunityButton where="footer_home" />
        <SocialLinks />
        <nav aria-label="Company and legal links" className="grid w-full max-w-md grid-cols-2 gap-x-6 gap-y-5 text-caption">
          <div className="flex flex-col gap-1">
            <span className="mb-1 text-overline font-bold uppercase tracking-wider text-text-tertiary">KHEL-O</span>
            <Link href="/about" className="flex min-h-[40px] items-center text-text-secondary hover:text-primary transition-colors">About us</Link>
            <Link href="/careers" className="flex min-h-[40px] items-center text-text-secondary hover:text-primary transition-colors">Careers</Link>
            <Link href="/internships" className="flex min-h-[40px] items-center text-text-secondary hover:text-primary transition-colors">Internships</Link>
            <Link href="/contact" className="flex min-h-[40px] items-center text-text-secondary hover:text-primary transition-colors">Contact us</Link>
            <Link href="/browse" className="flex min-h-[40px] items-center text-text-secondary hover:text-primary transition-colors">Browse all cafés</Link>
          </div>
          <div className="flex flex-col gap-1">
            <span className="mb-1 text-overline font-bold uppercase tracking-wider text-text-tertiary">Legal</span>
            <Link href="/terms" className="flex min-h-[40px] items-center text-text-secondary hover:text-primary transition-colors">Terms</Link>
            <Link href="/privacy" className="flex min-h-[40px] items-center text-text-secondary hover:text-primary transition-colors">Privacy</Link>
            <Link href="/refund-policy" className="flex min-h-[40px] items-center text-text-secondary hover:text-primary transition-colors">Cancellations &amp; refunds</Link>
            <Link href="/shipping-policy" className="flex min-h-[40px] items-center text-text-secondary hover:text-primary transition-colors">Service delivery</Link>
          </div>
        </nav>
        <p className="text-center text-overline text-text-tertiary">
          © {new Date().getFullYear()} KHEL-O · Made with love in Hyderabad
        </p>
        <PageEnd />
      </footer>
    </div>
  );
}
