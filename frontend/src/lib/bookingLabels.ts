/** What the person at the desk needs to get ready for a booking, in plain words. */
export function groupLabel(b: {
  seatsCount?: number | null;
  playersCount?: number | null;
  isRoom?: boolean;
}): string | null {
  const seats = b.seatsCount ?? 1;
  const players = b.playersCount ?? seats;
  if (b.isRoom) return `Cabin · ${players} PC${players === 1 ? '' : 's'}`;
  if (players > seats) return `${players} players sharing ${seats} console${seats === 1 ? '' : 's'}`;
  if (seats > 1) return `${seats} machines`;
  return null;
}

/** On the pass, for 2 or more people on a console. Null for one player, PCs and cabins. */
export function controllerNote(b: { seatsCount?: number | null; playersCount?: number | null; isRoom?: boolean; isConsole?: boolean }): string | null {
  const players = b.playersCount ?? b.seatsCount ?? 1;
  if (!b.isConsole || b.isRoom || players < 2) return null;
  return `Playing together? Ask the café for ${players === 2 ? '2' : 'extra'} controllers and play co-op games too.`;
}

/** For admins: always says how many people, so "1 hr, ₹400" never looks like a wrong price. */
export function peopleLabel(b: { seatsCount?: number | null; playersCount?: number | null; isRoom?: boolean }): string {
  const seats = b.seatsCount ?? 1;
  const players = b.playersCount ?? seats;
  if (b.isRoom || players > seats) return groupLabel(b) as string;
  if (seats > 1) return `${players} player${players === 1 ? '' : 's'}, ${seats} setups`;
  return '1 player';
}
