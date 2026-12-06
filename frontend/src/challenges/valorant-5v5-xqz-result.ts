/**
 * How the Valorant 5v5 at XQZ ended (Sat 5 Dec 2026). The Champions page, the Home and Explore cards
 * and the community post all read from here, so the words and photos live in one place.
 */
export const VALORANT_RESULT = {
  slug: 'valorant-5v5-xqz',
  title: 'Valorant 5v5 at XQZ',
  dateLabel: 'Sat 5 Dec 2026',
  dateIso: '2026-12-05',
  venue: 'XQZ Gaming Cafe',
  area: 'Gachibowli, Hyderabad',
  cafePath: '/cafe/xqz-hyderabad-gachibowli',
  champions: { name: 'NHK', label: 'Team NHK', photo: '/challenges/valorant-5v5-xqz/champions.jpg', alt: 'Team NHK, the champions, with their prize' },
  runnersUp: { name: 'Code Esports', label: 'Code Esports', photo: '/challenges/valorant-5v5-xqz/runners-up.jpg', alt: 'Code Esports, the runners-up, with their prize' },
  albumUrl: 'https://photos.app.goo.gl/JY8Eca1Btg2M2eZf6',
  albumQr: '/challenges/valorant-5v5-xqz/photos-qr.png',
  /** The page everyone lands on now that sign-ups are over. */
  path: '/valorant',
} as const;
