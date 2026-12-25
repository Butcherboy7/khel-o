/** One-tap questions for people who are only browsing. The admin report (behaviour_report.py QUICK_QUESTIONS) knows the same keys. */
export interface QuickQuestion { key: string; text: string; options: { key: string; label: string }[] }

export const QUICK_QUESTIONS: QuickQuestion[] = [
  { key: 'game', text: 'What do you play most?', options: [{ key: 'gta6', label: 'GTA 6' }, { key: 'valorant', label: 'Valorant' }, { key: 'eafc', label: 'EA FC' }, { key: 'cod', label: 'Call of Duty' }, { key: 'other', label: 'Something else' }] },
  { key: 'squad', text: 'How many of you usually play?', options: [{ key: '1', label: 'Just me' }, { key: '2', label: '2 of us' }, { key: '3_4', label: '3 or 4' }, { key: '5_plus', label: '5 or more' }] },
  { key: 'budget', text: 'What feels fair for an hour?', options: [{ key: 'u100', label: 'Under ₹100' }, { key: '100_150', label: '₹100 to ₹150' }, { key: '150_200', label: '₹150 to ₹200' }, { key: '200_plus', label: 'Over ₹200' }] },
  { key: 'time', text: 'When do you usually play?', options: [{ key: 'weekday_eve', label: 'Weekday evenings' }, { key: 'weekend_day', label: 'Weekend days' }, { key: 'weekend_night', label: 'Weekend nights' }, { key: 'late', label: 'Late night' }] },
  { key: 'drink', text: 'What do you drink while you play?', options: [{ key: 'energy', label: 'Energy drink' }, { key: 'chai_coffee', label: 'Chai or coffee' }, { key: 'cold', label: 'Cold drink' }, { key: 'nothing', label: 'Nothing' }] },
  { key: 'own', text: 'What do you have at home?', options: [{ key: 'ps5', label: 'PS5' }, { key: 'xbox', label: 'Xbox' }, { key: 'pc', label: 'Gaming PC' }, { key: 'none', label: 'None of these' }] },
];

export interface QuickState { done: string[]; at: number }

const DAY = 86_400_000;
/** Days of quiet after an answer, and after a "no thanks". */
export const QUIET_AFTER_ANSWER = 2 * DAY;
export const QUIET_AFTER_CLOSE = 14 * DAY;

/** The next question to show, or null while it should stay quiet. `at` is when asking is allowed again. */
export function nextQuick(state: QuickState | null, now: number): QuickQuestion | null {
  if (state && now < state.at) return null;
  return QUICK_QUESTIONS.find((q) => !state?.done.includes(q.key)) ?? null;
}
