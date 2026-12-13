/** A curated team challenge: the words and media its pages show. Prices,
 *  slots and counts come from the API (the server enforces them). */
export type TeamIcon = 'crosshair' | 'users' | 'timer' | 'card' | 'whatsapp' | 'instagram' | 'pin' | 'trophy';

export interface TeamChallengeConfig {
  slug: string;
  title: string;
  /** The two lines of the big hero title. */
  titleTop: string;
  titleBottom: string;
  subtitle: string;
  game: string;
  mode: string;
  prizeTotal: number;
  venue: {
    name: string;
    shortName: string;
    city: string;
    address: string;
    googleMapsUrl: string;
    /** The café's own logo (white on transparent), shown beside KHEL-O in the header. */
    logo: string;
    instagramHandle: string | null;
    /** The café's KHEL-O page, for practice bookings. */
    bookingSlug: string | null;
  };
  links: {
    kheloInstagramHandle: string;
    communityInvite: string;
    /** Digits with country code, e.g. 919876543210. */
    supportWhatsApp: string | null;
    /** Shown with WhatsApp: a number to call and an email for any problem. */
    supportPhone?: string | null;
    supportEmail?: string | null;
  };
  /** Wording that changes with every edition (dates, format, prices before the API answers). */
  edition: {
    dateShort: string;
    whenValue: string;
    whenSub: string;
    checkInNote: string;
    matchDayTitle: string;
    formatNote: string;
    practiceNote: string | null;
    waitlistNote: string;
    fallbackPrice: { team: number; solo: number };
  };
  /** Second and later editions: the "last time" video, the field, the two-day plan. Absent for the first edition. */
  launch?: {
    /** When sign-ups open, ISO. The page shows "opens <date>" before this. */
    opensAt: string;
    recap: { video: string; poster: string; label: string; caption: string };
    /** "16 teams", "80 players": facts of this edition. */
    field: { value: string; label: string }[];
    days: { day: string; date: string; checkIn: string; steps: { time: string; text: string }[] }[];
    /** What the last edition did: a line shown with the recap (only true facts). */
    lastTime: string;
    /** The badge and line in the hero that say this is not the first one. */
    hero: { badge: string; line: string };
    /** Silent film for the first screen: plays once, then the photos run, then it loops. */
    heroFilm?: { wide: string; tall: string };
  };
  /** The next edition's slug: the admin desk then offers a one-tap WhatsApp invite to everyone from this one. */
  /** Set when a next edition is planned: the admin desk then offers a one-tap WhatsApp invite to everyone from this one. */
  nextEditionSlug?: string;
  sponsors: { name: string; logo: string; url: string | null }[];
  dates: {
    registrationCloses: string;
    bracketDraw: string;
    reportingTime: string;
    checkInCloses: string;
    firstMatch: string;
  };
  prizes: { place: number; label: string; cash: number }[];
  prizeExtra: string;
  /** The line under the rewards: who gives them. */
  sponsorLine: string;
  media: {
    heroVideo: string;
    heroPoster: string;
    photos: { src: string; srcSmall: string; alt: string }[];
  };
  /** What the cafe provides, so nobody brings their own setup. */
  provided: { headline: string; line: string; specs: { label: string; value: string }[]; extras: string; /** Hero card text; defaults to "bring nothing" wording. */ heroLine?: string };
  skirmish: { icon: TeamIcon; text: string }[];
  howItWorks: { icon: TeamIcon; text: string }[];
  timeline: { time: string; text: string }[];
  instagramReasons: string[];
  lateRule: string;
  rules: { group: string; items: string[] }[];
  faq: { q: string; a: string }[];
  /** The one checkbox before paying. */
  agreeLine: string;
  /** Invite message; {link} becomes the captain's link. Plain text so the config can pass from server to client. */
  shareText: string;
  storyLine: string;
  /** WhatsApp / Instagram link preview for this edition (1200x630). Without it the page uses the 1.0 poster. */
  linkPreview?: { image: string; width: number; height: number; title: string; description: string };
  disclaimer: string;
}
