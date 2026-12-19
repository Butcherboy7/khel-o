/** The message for people who were on the 1.0 waitlist: no apology, a promise kept.
 *  Rewards: 1.0 was worth ₹5,000, 2.0 is worth ₹8,000, so "bigger" is true. Words: "rewards", no reserved spots.
 *  The full https:// link is the last line, so WhatsApp loads the banner. */
export const WAITLIST_2_LINK = 'https://khel-o.com/c/valo2-waitlist';

export function waitlistToTwoPointO(first: string): string {
  return `Hey ${first}, as promised, you come first for VALO 2.0.

You waited for a spot in 1.0, so you hear about 2.0 before anyone else, and the rewards are bigger now: worth ₹8,000, up from ₹5,000.

Sat 16 and Sun 17 Jan at XQZ, 16 teams of 5. 540Hz monitors, RTX 5060 Ti PCs and Logitech Pro X Superlight 2 mice, all provided. Solo is fine, we will put you in a team.

Now come and prove you can win it. Team NHK are the defending champions. Dethrone them.

${WAITLIST_2_LINK}`;
}
