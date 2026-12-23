/**
 * Games people are about to search for. GTA 6 taught us this: "gaming cafe" searches in India more than doubled
 * the week it came out (Google Trends: 30 to 72), and the page has to exist BEFORE that week to rank.
 *
 * Add a game here 4 to 8 weeks before release and its page (/play/<slug>), sitemap entry and home link appear.
 * `slug` must match the game's name as owners list it, because the page starts showing real, bookable
 * setups by itself the moment a café lists the game. Until then it says plainly that none has confirmed it.
 * Dates only from the publisher; keep the source next to them.
 */
export interface UpcomingGame {
  slug: string;
  name: string;
  /** Short name for buttons and titles. */
  short: string;
  /** Release date for the platform below, YYYY-MM-DD. */
  date: string;
  dateLabel: string;
  /** The device at a café that plays it, as a landing page slug. */
  device: 'playstation' | 'pc-gaming';
  deviceName: string;
  line: string;
  facts: string[];
  source: string;
}

export const UPCOMING_GAMES: UpcomingGame[] = [
  {
    slug: 'forza-horizon-6',
    name: 'Forza Horizon 6',
    short: 'Forza Horizon 6',
    date: '2027-01-26',
    dateLabel: '26 January 2027',
    device: 'playstation',
    deviceName: 'PS5',
    line: 'Forza Horizon 6 comes to PS5 on 26 January 2027. It is already out on Xbox and PC.',
    facts: ['It is set in Japan.', 'Premium Edition owners on PS5 can start on 21 January.'],
    source: 'Playground Games on Forza.net, 8 Oct 2026',
  },
  {
    slug: 'god-of-war-laufey',
    name: 'God of War Laufey',
    short: 'God of War Laufey',
    date: '2027-02-16',
    dateLabel: '16 February 2027',
    device: 'playstation',
    deviceName: 'PS5',
    line: 'God of War Laufey comes out on 16 February 2027, only on PS5.',
    facts: ['It is a PS5 game: it does not run on PS4, Xbox or PC.'],
    source: 'Sony at San Diego Comic-Con, 24 Jul 2026',
  },
];

export const UPCOMING_BY_SLUG: Record<string, UpcomingGame> = Object.fromEntries(UPCOMING_GAMES.map((g) => [g.slug, g]));
