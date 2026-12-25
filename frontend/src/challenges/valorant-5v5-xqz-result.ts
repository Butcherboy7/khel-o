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
  champions: { name: 'NHK', label: 'Team NHK', photo: '/challenges/valorant-5v5-xqz/champions.jpg', small: '/challenges/valorant-5v5-xqz/champions-900.webp', alt: 'Team NHK, the champions, with their prize' },
  runnersUp: { name: 'Code Esports', label: 'Code Esports', photo: '/challenges/valorant-5v5-xqz/runners-up.jpg', small: '/challenges/valorant-5v5-xqz/runners-up-900.webp', alt: 'Code Esports, the runners-up, with their prize' },
  albumUrl: 'https://photos.app.goo.gl/JY8Eca1Btg2M2eZf6',
  albumQr: '/challenges/valorant-5v5-xqz/photos-qr.png',
  /** The page everyone lands on now that sign-ups are over. */
  path: '/valorant',
} as const;

/** 18 stills from the day (picked from the event album). Thumbs are 640px, full size 1600px. */
const ORDER = [9, 12, 4, 3, 16, 10, 5, 6, 13, 14, 15, 2, 1, 7, 8, 11, 17, 18];
const ALTS: Record<number, string> = {
  9: 'Two players smiling and flashing peace signs', 12: 'Two players with peace and thumbs-up signs under the sticky-note wall', 4: 'Three people posing with event lanyards',
  3: 'Players posing together in the lounge', 16: 'A player mid-round on a Valorant match', 10: 'Valorant on screen while a player focuses', 5: 'Teams around a red table under the sticky-note wall',
  6: 'Players flashing signs across the red table', 13: 'A player in a green jersey holding a phone at the table', 14: 'Two players smiling and giving a thumbs up', 15: 'A player in a Loyola jersey pointing at the camera',
  2: 'A team lined up in front of the wall', 1: 'A team lined up before their match', 7: 'The room full of players at the tables', 8: 'The crowd around the tables watching a match', 11: 'A player at a PC with a headset on', 17: 'A close look at a Valorant match', 18: 'A player in headphones at a Valorant match',
};
export const VALORANT_PHOTOS = ORDER.map((n) => ({
  full: `/community/valorant-5v5-xqz/p${String(n).padStart(2, '0')}.webp`,
  thumb: `/community/valorant-5v5-xqz/t${String(n).padStart(2, '0')}.webp`,
  alt: `${ALTS[n]} at the Valorant 5v5, XQZ Gaming Cafe`,
}));

/** The newest result on the community page. Changing this lights the red dot again for everyone who has not seen it. */
export const LATEST_RESULT_ID = 'valorant-5v5-xqz';
