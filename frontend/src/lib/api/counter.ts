import { apiClient, call } from './client';

/** The Counter (point of sale). See backend app/api/v1/counter.py and app/services/counter_service.py. */

export type Mode = 'cash' | 'upi' | 'card';
export type MachineState = 'free' | 'playing' | 'timeup' | 'held' | 'khelo' | 'playing_khelo' | 'off';

export interface CounterSession {
  id: string;
  status: 'held' | 'playing' | 'finished' | 'cancelled';
  kind: 'timed' | 'open' | 'day';
  machine_no: number;
  machine: string;
  name: string | null;
  phone: string | null;
  controllers: number;
  date: string;
  from: string; // HH:MM
  to: string;
  started_at: string | null;
  planned_minutes: number | null;
  bill: number;
  paid: number;
  owes: number;
  time_up: boolean;
  discount: number;
}

export interface KheloInfo {
  id: string;
  reference: string;
  name: string;
  from: string;
  to: string;
  seats: number;
  checked_in: boolean;
}

export interface CounterMachine {
  no: number;
  label: string;
  state: MachineState;
  session: CounterSession | null;
  khelo: KheloInfo | null;
}

export interface CounterSetup {
  tier_id: string;
  name: string;
  platform: string | null;
  taxonomy_key: string | null;
  activity_kind: string | null;
  tier_type: string;
  default_minutes: number;
  min_minutes: number;
  price_per_hour: number;
  controllers: boolean;
  machines: CounterMachine[];
  upcoming_khelo: KheloInfo[];
}

export interface CounterFloor {
  cafe: { id: string; name: string };
  now: string;
  now_min: number;
  setups: CounterSetup[];
}

export interface DayRow {
  kind: 'session' | 'khelo';
  id: string;
  status: string;
  session_kind: string;
  setup_key: 'pc' | 'ps5' | 'sim' | 'hado' | 'other';
  by_mode: Record<string, number>;
  from: string;
  to: string | null;
  minutes: number;
  machine: string | null;
  setup: string;
  name: string | null;
  phone: string | null;
  modes: string[];
  amount: number;
  paid: number;
  owes: number;
  controllers: number;
  source: 'walkin' | 'khelo';
  reference?: string;
}

export interface Tally {
  total: number;
  cash: number;
  upi: number;
  card: number;
  khelo: number;
  still_to_collect: number;
  still_to_collect_finished: number;
  advance_held: number;
  sales: number;
  difference: number;
}

export interface CounterDay {
  date: string;
  rows: DayRow[];
  sales: { id: string; category: string; amount: number; mode: Mode; note: string | null; at: string }[];
  tally: Tally;
  closed: { counted_cash: number; expected_cash: number; note: string | null; at: string } | null;
}

export interface SlotChip {
  minute: number;
  label: string;
  ok: boolean;
  reason: 'Khelo' | 'Held' | 'Busy' | null;
  past: boolean;
}

export interface StartBody {
  tier_id: string;
  machine_no: number;
  kind?: 'timed' | 'open' | 'day';
  minutes?: number;
  from_time?: string;
  to_time?: string;
  date?: string;
  name?: string;
  phone?: string;
  controllers?: number;
  pay_mode?: Mode;
  pay_amount?: number;
}

const base = '/api/v1/owner/counter';

export const counterApi = {
  floor: () => call<CounterFloor>(() => apiClient.get(`${base}/floor`)),
  day: (date?: string) => call<CounterDay>(() => apiClient.get(`${base}/day`, { params: date ? { date } : {} })),
  slots: (tier_id: string, machine_no: number, minutes: number, date?: string) =>
    call<SlotChip[]>(() => apiClient.get(`${base}/slots`, { params: { tier_id, machine_no, minutes, ...(date ? { date } : {}) } })),
  quote: (tier_id: string, minutes: number, controllers: number) =>
    call<{ price: number }>(() => apiClient.get(`${base}/quote`, { params: { tier_id, minutes, controllers } })),
  start: (b: StartBody) => call<{ id: string; status: string }>(() => apiClient.post(`${base}/sessions`, b)),
  begin: (id: string) => call<unknown>(() => apiClient.post(`${base}/sessions/${id}/begin`)),
  extend: (id: string, minutes = 30) => call<unknown>(() => apiClient.post(`${base}/sessions/${id}/extend`, { minutes })),
  end: (id: string, body: { payments: { mode: Mode; amt: number }[]; discount?: number; reason?: string }) =>
    call<{ bill: number }>(() => apiClient.post(`${base}/sessions/${id}/end`, body)),
  reopen: (id: string) => call<unknown>(() => apiClient.post(`${base}/sessions/${id}/reopen`)),
  collect: (id: string, mode: Mode, amount?: number) =>
    call<{ collected: number }>(() => apiClient.post(`${base}/sessions/${id}/collect`, { mode, amount })),
  edit: (id: string, body: { name?: string; phone?: string; change_mode_to?: Mode }) =>
    call<unknown>(() => apiClient.patch(`${base}/sessions/${id}`, body)),
  move: (id: string, machine_no: number) => call<unknown>(() => apiClient.post(`${base}/sessions/${id}/move`, { machine_no })),
  remove: (id: string) => call<unknown>(() => apiClient.delete(`${base}/sessions/${id}`)),
  restore: (id: string) => call<unknown>(() => apiClient.post(`${base}/sessions/${id}/restore`)),
  sale: (b: { category: 'food' | 'drinks' | 'other'; amount: number; mode: Mode; note?: string }) =>
    call<unknown>(() => apiClient.post(`${base}/sales`, b)),
  removeSale: (id: string) => call<unknown>(() => apiClient.delete(`${base}/sales/${id}`)),
  closeDay: (b: { counted_cash: number; note?: string; date?: string }) =>
    call<{ expected_cash: number; counted_cash: number; difference: number }>(() => apiClient.post(`${base}/close`, b)),
  checkin: (bookingId: string) => call<unknown>(() => apiClient.post(`/api/v1/owner/bookings/${bookingId}/checkin`, { method: 'manual' })),
};

/** A readable message from a failed call (the API sends plain-language reasons). */
export function counterError(e: unknown): string {
  const any = e as { message?: string; response?: { data?: { error?: { message?: string }; detail?: unknown } } };
  const m = any?.response?.data?.error?.message;
  if (m) return m;
  const d = any?.response?.data?.detail;
  if (typeof d === 'string') return d;
  return any?.message || 'Something went wrong. Try again.';
}
