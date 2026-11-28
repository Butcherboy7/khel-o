// Cafés confirmed (by KHEL-O) to have GTA 6 installed. Only these get the "Has GTA 6" stamp;
// a PS5 café that joins later shows without it until it's confirmed and added here.
// (The name is from before launch, when the stamp said "Pre-ordered".)
export const PREORDERED_CAFE_IDS = new Set([
  '73484598-b6a8-4118-82b9-7df16d03ed05', // DG Gaming Cafe
  '69a24177-fc5f-4c07-a792-dacf7c2d147b', // Rockstar Gaming Cafe
  '596ebec6-7dd5-480a-bf40-327d7f4c1e7e', // AdamsDen Gaming Lounge (told KHEL-O 2026-10-18)
  '5141f3a6-f144-418b-96b6-c26d516664c1', // XQZ Hyderabad, Gachibowli: all 4 PS5s have GTA 6 (owner, 2026-11-24)
]);

/** Shown first, in this order, in every GTA 6 café list; the rest follow by price. */
export const GTA6_PINNED_ORDER = [
  '5141f3a6-f144-418b-96b6-c26d516664c1', // XQZ Hyderabad
  'b237e869-cd95-46f4-b672-24628cb71c8a', // KP Gaming Hub & Cafe (₹120 GTA 6, cheapest; shows ₹119)
  'bb6c5f48-c070-4fb0-a8a2-7ce7d3225826', // SD Elite Gaming Zone
  '596ebec6-7dd5-480a-bf40-327d7f4c1e7e', // AdamsDen Gaming Lounge
];

/** Real GTA 6 photos taken at the café, used on its GTA 6 card instead of the café's cover photo. */
export const GTA6_CARD_PHOTOS: Record<string, string> = {
  '5141f3a6-f144-418b-96b6-c26d516664c1': '/gta6/xqz-2.jpg', // XQZ: GTA 6 on the PS5 couch zone
};

export const GTA6_RELEASE = { iso: '2026-11-19', label: '19 November 2026' };

// [slug, shown name, the city names a café's address can carry (see constants/cities.ts)]
const CITY_ROWS: [string, string, string[]][] = [
  ['hyderabad', 'Hyderabad', ['Hyderabad', 'Kukatpally', 'Secunderabad', 'Gachibowli', 'Madhapur', 'Kondapur', 'Miyapur', 'Hitech City', 'Afzal Nagar']],
  ['bengaluru', 'Bengaluru', ['Bengaluru']],
  ['mumbai', 'Mumbai', ['Mumbai', 'Thane', 'Navi Mumbai']],
  ['delhi', 'Delhi NCR', ['Delhi', 'Gurugram', 'Noida', 'Ghaziabad', 'Faridabad']],
  ['chennai', 'Chennai', ['Chennai']],
  ['pune', 'Pune', ['Pune']],
  ['kolkata', 'Kolkata', ['Kolkata', 'Howrah']],
  ['ahmedabad', 'Ahmedabad', ['Ahmedabad', 'Gandhinagar']],
  ['jaipur', 'Jaipur', ['Jaipur']],
  ['lucknow', 'Lucknow', ['Lucknow']],
  ['chandigarh', 'Chandigarh', ['Chandigarh', 'Mohali']],
  ['surat', 'Surat', ['Surat']],
  ['indore', 'Indore', ['Indore']],
  ['bhopal', 'Bhopal', ['Bhopal']],
  ['nagpur', 'Nagpur', ['Nagpur']],
  ['kochi', 'Kochi', ['Kochi']],
  ['thiruvananthapuram', 'Thiruvananthapuram', ['Thiruvananthapuram']],
  ['coimbatore', 'Coimbatore', ['Coimbatore']],
  ['visakhapatnam', 'Visakhapatnam', ['Visakhapatnam']],
  ['vijayawada', 'Vijayawada', ['Vijayawada', 'Guntur']],
  ['patna', 'Patna', ['Patna']],
  ['bhubaneswar', 'Bhubaneswar', ['Bhubaneswar', 'Cuttack']],
  ['guwahati', 'Guwahati', ['Guwahati']],
  ['ranchi', 'Ranchi', ['Ranchi']],
  ['raipur', 'Raipur', ['Raipur']],
  ['dehradun', 'Dehradun', ['Dehradun']],
  ['vadodara', 'Vadodara', ['Vadodara']],
  ['rajkot', 'Rajkot', ['Rajkot']],
  ['mysuru', 'Mysuru', ['Mysuru']],
  ['mangaluru', 'Mangaluru', ['Mangaluru']],
  ['nashik', 'Nashik', ['Nashik']],
  ['kanpur', 'Kanpur', ['Kanpur']],
  ['agra', 'Agra', ['Agra']],
  ['varanasi', 'Varanasi', ['Varanasi']],
  ['ludhiana', 'Ludhiana', ['Ludhiana']],
  ['amritsar', 'Amritsar', ['Amritsar']],
  ['jodhpur', 'Jodhpur', ['Jodhpur']],
  ['udaipur', 'Udaipur', ['Udaipur']],
  ['goa', 'Goa', ['Panaji', 'Margao', 'Mapusa', 'Vasco da Gama']],
  ['madurai', 'Madurai', ['Madurai']],
  ['jammu', 'Jammu', ['Jammu']],
];

/** The pages under /gta6/<slug>. "india" lists every city KHEL-O has a PS5 café in. */
export const GTA6_PLACES: Record<string, { name: string; cities: string[] }> = {
  ...Object.fromEntries(CITY_ROWS.map(([slug, name, cities]) => [slug, { name, cities }])),
  india: { name: 'India', cities: CITY_ROWS.flatMap(([, , cities]) => cities) },
};

/** Every city page, not the all-India one. */
export const GTA6_CITY_SLUGS = CITY_ROWS.map(([slug]) => slug);

/**
 * Indexing policy for /gta6/<city>. DECISION 2026-11-28: every existing city page stays indexed and in the
 * sitemap, because the pages are a deliberate demand-capture asset for cities without a café. Nothing is
 * noindexed or removed without separate written approval.
 *
 * The switch below exists only so a future, approved change is a one-line edit. It is OFF.
 * If ever turned on, `GTA6_CITY_INDEX_REVIEW` lists the cities that Search Console (3 months to 25 Nov 2026)
 * shows with 2+ clicks and that must stay indexed: bengaluru 10, mumbai 10, chennai 5, rajkot 5, pune 4,
 * kolkata 3, delhi 2.
 */
export const GTA6_NOINDEX_EMPTY_CITIES = false;
export const GTA6_CITY_INDEX_REVIEW: string[] = ['bengaluru', 'mumbai', 'chennai', 'pune', 'rajkot', 'delhi', 'kolkata'];

export function isGta6CityIndexable(slug: string, liveCafeCount: number): boolean {
  if (!GTA6_NOINDEX_EMPTY_CITIES) return true;
  return liveCafeCount >= 1 || GTA6_CITY_INDEX_REVIEW.includes(slug);
}

/** The biggest cities, linked from the top of /gta6 and /gta6/near-me. */
export const GTA6_TOP_CITY_SLUGS = ['hyderabad', 'bengaluru', 'mumbai', 'delhi', 'chennai', 'pune', 'kolkata', 'ahmedabad'];
