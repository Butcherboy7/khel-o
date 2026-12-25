/**
 * The one big line KHEL-O uses. It is a goal, not a ranking: other platforms list more cafés and nobody publishes
 * growth numbers, so "India's biggest" is only ever said as what we are building. Always say it with the real count.
 */
export const MISSION = "Help build India's biggest gaming café community.";

const STEPS = [500, 1000, 2500, 5000, 10000, 25000, 50000, 100000];

/** The next number to reach together, and how far along we are (0-100). */
export function milestone(members: number): { next: number; percent: number } {
  const next = STEPS.find((s) => s > members) ?? Math.ceil((members + 1) / 100000) * 100000;
  return { next, percent: Math.max(0, Math.min(100, Math.round((members / next) * 100))) };
}
