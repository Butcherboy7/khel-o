/**
 * Poster art for the "Games available" row.
 *
 * Games with licensed artwork (the founder confirmed they hold permission) use it; every other game gets an original
 * generated poster (two colours from its name). To add artwork, put the image in `public/games/<key>.jpg` and add the
 * key here: it replaces the generated poster everywhere.
 */
const steam = (file: string) => `/games/${file}.jpg`;

export const GAME_ART: Record<string, string> = {
  // Artwork already used across the app for the GTA 6 launch.
  gta6: '/drops/gta6-square.jpg',
  // Official store portrait art, used with the founder's licence (see public/games). Several spellings per game
  // because cafés type names themselves.
  counterstrike2: steam('counterstrike2'), cs2: steam('counterstrike2'), counterstrike: steam('counterstrike2'),
  dota2: steam('dota2'),
  gtav: steam('gtav'), gta5: steam('gtav'), gtavonline: steam('gtav'), gta5online: steam('gtav'), grandtheftautov: steam('gtav'),
  apexlegends: steam('apexlegends'), apex: steam('apexlegends'),
  mortalkombat1: steam('mortalkombat1'), mortalkombat: steam('mortalkombat1'), mk1: steam('mortalkombat1'), mortalkombat11: steam('mortalkombat11'), mk11: steam('mortalkombat11'),
  tekken8: steam('tekken8'), tekken: steam('tekken8'),
  halflifealyx: steam('halflifealyx'),
  beatsaber: steam('beatsaber'),
  godofwarragnarok: steam('godofwarragnarok'), godofwarragnark: steam('godofwarragnarok'), godofwar: steam('godofwarragnarok'),
  ghostoftsushima: steam('ghostoftsushima'),
  spidermanmilesmorales: steam('spidermanmilesmorales'),
  spiderman2: steam('spiderman2'), marvelsspiderman2: steam('spiderman2'), marvelsspiderman: steam('spiderman2'), spiderman: steam('spiderman2'),
  eafc24: steam('eafc24'), easportsfc24: steam('eafc24'),
  eafc25: steam('eafc25'), easportsfc25: steam('eafc25'), fifa: steam('eafc25'), eafc: steam('eafc25'), easportsfc: steam('eafc25'), fc25: steam('eafc25'),
  forza: steam('forzahorizon5'), forzahorizon5: steam('forzahorizon5'),
  callofduty: steam('callofduty'), callofdutywarzone: steam('callofduty'), callofdutymodernwarfareiii: steam('callofduty'), warzone: steam('callofduty'), cod: steam('callofduty'),
  valorant: steam('valorant'), valo: steam('valorant'),
  fortnite: steam('fortnite'),
  marvelrivals: steam('marvelrivals'), rivals: steam('marvelrivals'),
  granturismo7: steam('granturismo7'), granturismo: steam('granturismo7'), gt7: steam('granturismo7'),
  streetfighter6: steam('streetfighter6'), streetfighter: steam('streetfighter6'), sf6: steam('streetfighter6'),
  nba2k24: steam('nba2k24'), nba2k: steam('nba2k24'),
  leagueoflegends: steam('leagueoflegends'), lol: steam('leagueoflegends'),
  reddeadredemption2: steam('reddeadredemption2'), rdr2: steam('reddeadredemption2'),
  ufc5: steam('ufc5'), ufc: steam('ufc5'), easportsufc5: steam('ufc5'),
  wwe2k25: steam('wwe2k25'), wwe: steam('wwe2k25'),
  uncharted: steam('unchartedlegacyofthieves'), splitfiction: steam('splitfiction'), ittakestwo: steam('ittakestwo'),
  blackmythwukong: steam('blackmythwukong'), cyberpunk2077: steam('cyberpunk2077'), eldenring: steam('eldenring'),
  ghostofyotei: steam('ghostofyotei'), godofwarlaufey: steam('godofwarlaufey'), astrobot: steam('astrobot'),
  eafc26: steam('eafc26'), easportsfc26: steam('eafc26'), fc26: steam('eafc26'), fifa26: steam('eafc26'),
  callofdutyblackops3: steam('callofdutyblackops3'), callofdutyblackopsiii: steam('callofdutyblackops3'),
  forzahorizon6: steam('forzahorizon6'), forzamotorsport: steam('forzamotorsport'),
  overwatch2: steam('overwatch2'), overwatch: steam('overwatch2'), rocketleague: steam('rocketleague'), minecraft: steam('minecraft'),
  haloinfinite: steam('haloinfinite'), halo: steam('haloinfinite'), gears5: steam('gears5'), seaofthieves: steam('seaofthieves'),
  mariokart: steam('mariokart8deluxe'), mariokart8deluxe: steam('mariokart8deluxe'), mariopartysuperstars: steam('mariopartysuperstars'),
  supersmashbrosultimate: steam('supersmashbrosultimate'), splatoon3: steam('splatoon3'),
  animalcrossingnewhorizons: steam('animalcrossingnewhorizons'), thelegendofzeldatearsofthekingdom: steam('zeldatearsofthekingdom'),
  needforspeed: steam('needforspeedunbound'), nfs: steam('needforspeedunbound'), needforspeedunbound: steam('needforspeedunbound'),
};

/** "GTA V Online" -> "gtavonline", "Counter-Strike 2" -> "counterstrike2". */
export function gameArtKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Cafés type game names their own way ("COD Warzone 2", "Valorant PC", "GTA VI"), so after the exact spellings above
 * a name that merely contains a known game still gets its art. Order matters: GTA 6 before GTA V.
 */
const LOOSE: Array<[string, string]> = [
  ['gta6', 'gta6'], ['gtavi', 'gta6'], ['grandtheftautovi', 'gta6'],
  ['valorant', 'valorant'], ['fortnite', 'fortnite'], ['marvelrivals', 'marvelrivals'],
  ['warzone', 'callofduty'], ['callofduty', 'callofduty'],
  ['counterstrike', 'counterstrike2'], ['cs2', 'counterstrike2'],
  ['apexlegends', 'apexlegends'], ['gtav', 'gtav'], ['grandtheftauto', 'gtav'],
  // A numbered game goes before its series, so it never gets the wrong box.
  ['fc26', 'eafc26'], ['forzahorizon6', 'forzahorizon6'], ['forzamotorsport', 'forzamotorsport'], ['mortalkombat11', 'mortalkombat11'], ['laufey', 'godofwarlaufey'],
  ['granturismo', 'granturismo7'], ['streetfighter6', 'streetfighter6'], ['leagueoflegends', 'leagueoflegends'], ['reddead', 'reddeadredemption2'],
  ['uncharted', 'uncharted'], ['splitfiction', 'splitfiction'], ['wukong', 'blackmythwukong'], ['cyberpunk', 'cyberpunk2077'], ['eldenring', 'eldenring'],
  ['ghostofyotei', 'ghostofyotei'], ['overwatch', 'overwatch2'], ['rocketleague', 'rocketleague'], ['minecraft', 'minecraft'], ['mariokart', 'mariokart'],
  ['eafc', 'eafc25'], ['fifa', 'eafc25'], ['tekken', 'tekken8'], ['mortalkombat', 'mortalkombat1'],
  ['forza', 'forza'], ['needforspeed', 'needforspeed'], ['dota', 'dota2'],
  ['spiderman2', 'spiderman2'], ['milesmorales', 'spidermanmilesmorales'], ['ghostoftsushima', 'ghostoftsushima'], ['godofwar', 'godofwarragnarok'], ['halflife', 'halflifealyx'], ['beatsaber', 'beatsaber'],
];

export function gameArtFor(name: string): string | null {
  const key = gameArtKey(name);
  if (GAME_ART[key]) return GAME_ART[key];
  const hit = LOOSE.find(([part]) => key.includes(part));
  return hit ? GAME_ART[hit[1]] ?? null : null;
}

/** True for GTA 6 under any spelling: it gets the "ready to play" treatment on the poster. */
export function isGta6(name: string): boolean {
  const key = gameArtKey(name);
  return key.includes('gta6') || key.includes('gtavi') || key.includes('grandtheftautovi');
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Two dark colours for a poster, the same every time for the same game. Lightness stays low so white text on top
 * always clears 4.5:1.
 */
export function posterColors(name: string): { from: string; to: string } {
  const h = hash(gameArtKey(name)) % 360;
  return { from: `hsl(${h} 58% 30%)`, to: `hsl(${(h + 48) % 360} 62% 13%)` };
}
