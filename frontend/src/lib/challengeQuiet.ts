/**
 * Pages where the challenge sheet never opens by itself. People there are choosing or booking a café
 * (lists, prices, guides, GTA 6, drops, checkout) or signing a café up, and the sheet covers what they came for.
 * It still opens on Home and Community, and the challenge keeps its cards everywhere else.
 */
const QUIET = ['/cafe', '/cafes', '/gta6', '/drops', '/guides', '/browse', '/bookings', '/login', '/register', '/list-your-cafe', '/details', '/partner', '/vote'];

export function challengeQuiet(path: string): boolean {
  return path.startsWith('/gaming-cafe') || QUIET.some((p) => path === p || path.startsWith(`${p}/`));
}
