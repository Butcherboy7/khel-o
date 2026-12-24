/**
 * Christmas and New Year extras. Everything here turns itself off after 3 January, India time:
 * the logo's hat, the snow, the greetings and the home links. The two guides stay, for next year's searches.
 */
export type FestivePhase = 'christmas' | 'newyear' | null;

function indiaDay(now: Date) {
  const [month, day, year] = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', month: 'numeric', day: 'numeric', year: 'numeric' }).format(now).split('/').map(Number);
  return { month, day, year };
}

/** Christmas 24 to 27 Dec, New Year 28 Dec to 3 Jan. */
export function festivePhase(now: Date = new Date()): FestivePhase {
  const { month, day } = indiaDay(now);
  if (month === 12 && day >= 24) return day <= 27 ? 'christmas' : 'newyear';
  return month === 1 && day <= 3 ? 'newyear' : null;
}

/** The New Year people are planning for: 2027 from 4 Jan 2026 until 3 Jan 2027. */
export function newYearNumber(now: Date = new Date()): number {
  const { month, day, year } = indiaDay(now);
  return month === 1 && day <= 3 ? year : year + 1;
}

const isNewYearNow = (now: Date) => indiaDay(now).month === 1;

/** Holidays still to come, whose timings we ask cafés about. Empty after 1 January. */
export function holidayDaysAhead(now: Date = new Date()): string[] {
  const { month, day } = indiaDay(now);
  if (month === 1) return day === 1 ? ['1 January'] : [];
  if (month !== 12 || day < 20) return [];
  return [...(day <= 25 ? ['25 December'] : []), '31 December', '1 January'];
}

/** Where the hello would be in the way: paying, scanning, showing a pass at the door, or a café's counter. */
export const helloQuiet = (path: string) =>
  /^\/(bookings\/new|gta6\/offer\/|details\/|debug|owner\/(counter|scanner))/.test(path) || /^\/challenge\/[^/]+\/(join|checkin|scan)/.test(path) || /^\/drops\/[^/]+\/pass/.test(path);

/** Owners, staff and people signing in get the greeting without a café to play at. */
export const helloPlain = (path: string) =>
  /^\/(owner|owners|admin|intern|login|register|forgot-password|reset-password|accept-invitation|list-your-cafe|partner|know-the-owner|demand|host-a-challenge)(\/|$)/.test(path);

/** The hello when someone opens the site during the holidays. */
export function festiveHello(now: Date = new Date()): { title: string; line: string } | null {
  const phase = festivePhase(now);
  if (!phase) return null;
  if (phase === 'christmas') return { title: 'Merry Christmas!', line: 'It’s the holiday season.' };
  return isNewYearNow(now) ? { title: `Happy New Year ${newYearNumber(now)}!`, line: 'New year, new high score.' } : { title: 'Happy holidays!', line: `${newYearNumber(now)} is loading. Bring your squad.` };
}

/** What you find when you tap the logo on Home. */
export function festiveGreetings(now: Date = new Date()): string[] {
  const phase = festivePhase(now);
  const y = newYearNumber(now);
  if (phase === 'christmas') return [
    'Merry Christmas from all of us at KHEL-O!',
    'Santa checked his list. You were AFK.',
    'Ho ho ho. Player 2 has joined.',
    'Loser buys the plum cake. Those are the rules.',
    'You found all the snow. Now go find your squad.',
  ];
  if (phase === 'newyear' && isNewYearNow(now)) return [
    `Happy New Year! ${y} loaded. Press start.`,
    'New save file created.',
    'New year, same aim. We can fix that.',
    'First win of the year is still up for grabs.',
    'You found all the confetti. Now go find your squad.',
  ];
  if (phase === 'newyear') return [
    `${y - 1}: final boss. One last game?`,
    `${y} is loading. Bring your friends.`,
    'Resolution: finish at least one game.',
    'No DJ. No dress code. Just controllers.',
    'You found all the confetti. Now go find your squad.',
  ];
  return [];
}

/** Lines under a confirmed booking while it is Christmas or New Year. */
export function festiveSendOffs(now: Date = new Date()): string[] | null {
  const phase = festivePhase(now);
  if (phase === 'christmas') return ['Merry Christmas. GG in advance.', 'Santa saved your spot.', 'Best gift this year: an hour with friends.'];
  if (phase === 'newyear') return isNewYearNow(now) ? ['Happy New Year. Game on.', 'New year, new high score.', 'Starting the year right.'] : ['Ending the year on a win.', 'One last game before midnight?', 'Year-end boss fight: booked.'];
  return null;
}

/** Typed into the search bar, only while it is on: a small surprise that also leads somewhere useful. */
export function festiveSearch(now: Date = new Date()): { id: string; group: string; title: string; subtitle: string; href: string; keywords: string }[] {
  if (!festivePhase(now)) return [];
  const y = newYearNumber(now);
  return [
    { id: 'santa', group: 'You found Santa', title: 'Ho ho ho! Merry Christmas', subtitle: 'Santa says: bring friends, not socks. See the Christmas plan', href: '/guides/christmas-in-hyderabad', keywords: 'santa claus christmas xmas x-mas ho merry snow gift' },
    { id: 'newyear', group: `${y} is loading`, title: `New Year ${y} with friends`, subtitle: 'No DJ, no dress code, just games. See the plan', href: '/guides/new-year-in-hyderabad', keywords: `new year eve nye happy party 31st december dec 31 ${y} countdown midnight` },
  ];
}
