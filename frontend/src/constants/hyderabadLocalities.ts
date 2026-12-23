/**
 * Hyderabad localities that get a discovery guide at /cafes/hyderabad/<slug>.
 * Centres come from OpenStreetMap (Nominatim), looked up 2026-11-28: they are the middle of the named area,
 * not a street address. Distances from them are straight-line kilometres, not travel times.
 */
export interface Locality {
  slug: string;
  name: string;
  lat: number;
  lon: number;
  /** One of the localities named as a priority. */
  priority?: boolean;
}

export const HYDERABAD_STATE = 'Telangana';

export const HYDERABAD_LOCALITIES: Locality[] = [
  { slug: 'gachibowli', name: 'Gachibowli', lat: 17.44362, lon: 78.35196, priority: true },
  { slug: 'madhapur', name: 'Madhapur', lat: 17.44089, lon: 78.39163, priority: true },
  { slug: 'kondapur', name: 'Kondapur', lat: 17.45879, lon: 78.37306, priority: true },
  { slug: 'hitec-city', name: 'HITEC City', lat: 17.44901, lon: 78.38314, priority: true },
  { slug: 'kukatpally', name: 'Kukatpally', lat: 17.49308, lon: 78.40544, priority: true },
  { slug: 'kphb-colony', name: 'KPHB Colony', lat: 17.4938, lon: 78.40177 },
  { slug: 'kompally', name: 'Kompally', lat: 17.53549, lon: 78.5097, priority: true },
  { slug: 'bowenpally', name: 'Bowenpally', lat: 17.46316, lon: 78.47254, priority: true },
  { slug: 'maisammaguda', name: 'Maisammaguda', lat: 17.56229, lon: 78.4538, priority: true },
  { slug: 'begumpet', name: 'Begumpet', lat: 17.44619, lon: 78.46302, priority: true },
  { slug: 'dilsukhnagar', name: 'Dilsukhnagar', lat: 17.36843, lon: 78.52343, priority: true },
  { slug: 'sainikpuri', name: 'Sainikpuri', lat: 17.48922, lon: 78.54249, priority: true },
  { slug: 'banjara-hills', name: 'Banjara Hills', lat: 17.41775, lon: 78.4399 },
  { slug: 'jubilee-hills', name: 'Jubilee Hills', lat: 17.43084, lon: 78.41029 },
  { slug: 'secunderabad', name: 'Secunderabad', lat: 17.43372, lon: 78.50068 },
  { slug: 'ameerpet', name: 'Ameerpet', lat: 17.4375, lon: 78.44825 },
  { slug: 'sr-nagar', name: 'SR Nagar', lat: 17.44523, lon: 78.44491 },
  { slug: 'miyapur', name: 'Miyapur', lat: 17.49816, lon: 78.35676 },
  { slug: 'chandanagar', name: 'Chandanagar', lat: 17.4873, lon: 78.33221 },
  { slug: 'lingampally', name: 'Lingampally', lat: 17.48818, lon: 78.31611 },
  { slug: 'nizampet', name: 'Nizampet', lat: 17.5154, lon: 78.3817 },
  { slug: 'bachupally', name: 'Bachupally', lat: 17.53665, lon: 78.36447 },
  { slug: 'manikonda', name: 'Manikonda', lat: 17.4, lon: 78.38617 },
  { slug: 'narsingi', name: 'Narsingi', lat: 17.38968, lon: 78.35596 },
  { slug: 'financial-district', name: 'Financial District', lat: 17.40425, lon: 78.33052 },
  { slug: 'nanakramguda', name: 'Nanakramguda', lat: 17.42178, lon: 78.33798 },
  { slug: 'tolichowki', name: 'Tolichowki', lat: 17.40029, lon: 78.41181 },
  { slug: 'mehdipatnam', name: 'Mehdipatnam', lat: 17.39426, lon: 78.43425 },
  { slug: 'attapur', name: 'Attapur', lat: 17.36722, lon: 78.43073 },
  { slug: 'rajendranagar', name: 'Rajendranagar', lat: 17.33462, lon: 78.40868 },
  { slug: 'shamshabad', name: 'Shamshabad', lat: 17.25726, lon: 78.3451 },
  { slug: 'lb-nagar', name: 'LB Nagar', lat: 17.35016, lon: 78.55109 },
  { slug: 'uppal', name: 'Uppal', lat: 17.40251, lon: 78.56126 },
  { slug: 'habsiguda', name: 'Habsiguda', lat: 17.41548, lon: 78.54269 },
  { slug: 'tarnaka', name: 'Tarnaka', lat: 17.42855, lon: 78.53794 },
  { slug: 'nacharam', name: 'Nacharam', lat: 17.42849, lon: 78.55281 },
  { slug: 'malkajgiri', name: 'Malkajgiri', lat: 17.45118, lon: 78.5369 },
  { slug: 'alwal', name: 'Alwal', lat: 17.50223, lon: 78.50886 },
  { slug: 'himayatnagar', name: 'Himayatnagar', lat: 17.40398, lon: 78.48819 },
  { slug: 'abids', name: 'Abids', lat: 17.38948, lon: 78.47718 },
  { slug: 'koti', name: 'Koti', lat: 17.38473, lon: 78.48366 },
  { slug: 'charminar', name: 'Charminar', lat: 17.3616, lon: 78.47464 },
  { slug: 'santosh-nagar', name: 'Santosh Nagar', lat: 17.34771, lon: 78.50437 },
  { slug: 'panjagutta', name: 'Panjagutta', lat: 17.42542, lon: 78.45175 },
  { slug: 'somajiguda', name: 'Somajiguda', lat: 17.42551, lon: 78.45852 },
  { slug: 'kothapet', name: 'Kothapet', lat: 17.37501, lon: 78.5406 },
  { slug: 'vanasthalipuram', name: 'Vanasthalipuram', lat: 17.33032, lon: 78.56828 },
  { slug: 'hayathnagar', name: 'Hayathnagar', lat: 17.32811, lon: 78.60454 },
  { slug: 'balanagar', name: 'Balanagar', lat: 17.47682, lon: 78.42196 },
  { slug: 'jeedimetla', name: 'Jeedimetla', lat: 17.51969, lon: 78.44689 },
  { slug: 'suchitra', name: 'Suchitra', lat: 17.50226, lon: 78.48377 },
  { slug: 'gajularamaram', name: 'Gajularamaram', lat: 17.52718, lon: 78.42001 },
  { slug: 'medchal', name: 'Medchal', lat: 17.634, lon: 78.4843 },
  { slug: 'ecil', name: 'ECIL', lat: 17.46381, lon: 78.57609 },
  { slug: 'kachiguda', name: 'Kachiguda', lat: 17.39004, lon: 78.49462 },
  { slug: 'musheerabad', name: 'Musheerabad', lat: 17.41914, lon: 78.49857 },
  { slug: 'amberpet', name: 'Amberpet', lat: 17.38618, lon: 78.51147 },
  { slug: 'sanath-nagar', name: 'Sanath Nagar', lat: 17.45226, lon: 78.44467 },
  { slug: 'moosapet', name: 'Moosapet', lat: 17.46853, lon: 78.42067 },
  { slug: 'yousufguda', name: 'Yousufguda', lat: 17.43875, lon: 78.42799 },
  { slug: 'madinaguda', name: 'Madinaguda', lat: 17.49179, lon: 78.34231 },
  { slug: 'pragathi-nagar', name: 'Pragathi Nagar', lat: 17.52002, lon: 78.39689 },
  { slug: 'hafeezpet', name: 'Hafeezpet', lat: 17.48344, lon: 78.36113 },
  { slug: 'kothaguda', name: 'Kothaguda', lat: 17.4587, lon: 78.36388 },
  { slug: 'gandipet', name: 'Gandipet', lat: 17.3873, lon: 78.3205 },
  { slug: 'chikkadpally', name: 'Chikkadpally', lat: 17.4009, lon: 78.4976 },
  { slug: 'afzal-nagar', name: 'Afzal Nagar', lat: 17.3827, lon: 78.5106 },
];

export const LOCALITY_BY_SLUG: Record<string, Locality> = Object.fromEntries(HYDERABAD_LOCALITIES.map((l) => [l.slug, l]));

/** Old or duplicate area URLs, and where they moved. */
export const LOCALITY_REDIRECTS: Record<string, string> = { 'chanda-nagar': 'chandanagar', kphb: 'kphb-colony', 'kukatpally-housing-board-colony': 'kphb-colony' };

/**
 * Where a café is, for cafés whose record has no coordinates. Read from each café's own Google Maps link on
 * 24 Dec 2026, so these are the café's pin, not the middle of its area. Ignored once the record has coordinates.
 */
export const CAFE_PINS: Record<string, [number, number]> = {
  '596ebec6-7dd5-480a-bf40-327d7f4c1e7e': [17.4846319, 78.3810805], // AdamsDen Gaming Lounge
  '73484598-b6a8-4118-82b9-7df16d03ed05': [17.469282, 78.4882325], // DG Gaming Cafe
  '5141f3a6-f144-418b-96b6-c26d516664c1': [17.4353662, 78.368286], // XQZ Hyderabad
  '69a24177-fc5f-4c07-a792-dacf7c2d147b': [17.4693661, 78.4858866], // Rockstar Gaming Cafe
  '5a6ae780-06ab-440d-ac35-36c37d52aa68': [17.5097252, 78.5084846], // Snooker Syndicate
  '97ead8af-97d5-42d9-8acb-1f3ea5a8a872': [17.5413166, 78.4886827], // Wild Gaming Cafe
  'bb6c5f48-c070-4fb0-a8a2-7ce7d3225826': [17.4870732, 78.4133526], // SD Elite Gaming Zone
  'b237e869-cd95-46f4-b672-24628cb71c8a': [17.381615, 78.5135262], // KP Gaming Hub & Cafe
  'bf7edbc5-7453-4906-8606-4ef138d38885': [17.4020025, 78.4952627], // SAGE MODE
};
