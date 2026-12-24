import type { JoinCard, JoinGroup } from '@/lib/api/acquisition';

/** Cafés joining, in the order the founder works: what needs them first. */
export const JOIN_GROUPS: { key: JoinGroup; title: string; hint: string }[] = [
  { key: 'check', title: 'Check these', hint: 'The owner did their part. Put it on KHEL-O, or ask for what is missing.' },
  { key: 'fixing', title: 'Owners need to fix these', hint: 'You asked for these. Each card shows what is left and whether anyone has messaged the owner.' },
  { key: 'go_live', title: 'Switch these live', hint: 'Players can see them but can’t book yet.' },
  { key: 'send_form', title: 'Send them the form', hint: 'The owner said yes on a call. They need the link to fill in their details.' },
  { key: 'intro', title: 'Call these owners', hint: 'A player knows the owner and gave us their number.' },
  { key: 'waiting', title: 'Haven’t finished the form', hint: 'They have the link but haven’t sent it. A reminder helps.' },
];
export const inOrder = (cards: JoinCard[]): JoinCard[] => JOIN_GROUPS.flatMap((g) => cards.filter((c) => c.group === g.key));

/**
 * The café before and after this one. `route` is the order when the founder started, so a café that moves to
 * another group after they act on it doesn't throw them somewhere else in the list.
 */
export function around(cards: JoinCard[], route: string[], id: string) {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const ids = [...route, ...inOrder(cards).map((c) => c.id).filter((x) => !route.includes(x))];
  const at = ids.indexOf(id);
  const find = (list: string[]) => byId.get(list.find((x) => byId.has(x)) ?? '') ?? null;
  const here = byId.get(id) ?? null;
  const mates = here ? cards.filter((c) => c.group === here.group) : [];
  return {
    prev: at > 0 ? find(ids.slice(0, at).reverse()) : null,
    next: at >= 0 ? find(ids.slice(at + 1)) : null,
    place: here ? `${mates.indexOf(here) + 1} of ${mates.length}` : '',
    title: here ? JOIN_GROUPS.find((g) => g.key === here.group)!.title : '',
  };
}
