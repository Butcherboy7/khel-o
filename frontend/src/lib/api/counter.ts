import { apiClient, call } from './client';

/** The Counter (point of sale). See backend app/api/v1/counter.py and app/services/counter_service.py. */

export type Mode = 'cash' | 'upi' | 'card';
export type MachineState = 'free' | 'playing' | 'timeup' | 'held' | 'khelo' | 'playing_khelo' | 'event' | 'off';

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
  half_way?: boolean;          // past half its time: ask if they will play longer
  room?: number;               // minutes that can still be added (0, 15, 30, 60)
  ask_leave?: boolean;         // no end time and nobody has said when they leave: ask
  leave_by?: string | null;    // "HH:MM" they said they would leave
  blocked?: string | null;     // why no time can be added
  discount: number;
  rate?: number | null;           // an agreed price per hour for this customer
  rate_reason?: string | null;
  reserved_for: ReserveLabel | null;
}

export type ReserveLabel = 'owner' | 'friend' | 'regular' | 'other';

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
  /** Set when the café has this machine on hold right now (an event, a private booking). */
  event: { reason: string; until: string } | null;
  /** HH:MM: the next thing that takes this free machine today (a held customer or an event). */
  free_until: string | null;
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
  /** The hardware this setup is (PS5 Pro, PS5 Standard...), so two setups never look the same. */
  model?: string | null;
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
  /** A held entry nobody came for: its seat is back on Khelo. */
  released?: boolean;
  reserved_for?: ReserveLabel | null;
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
  closed: { counted_cash: number; expected_cash: number; note: string | null; at: string; changed?: boolean } | null;
}

export interface SlotChip {
  minute: number;
  label: string;
  ok: boolean;
  reason: 'Khelo' | 'Held' | 'Busy' | 'Event' | null;
  past: boolean;
}

export interface StartBody {
  /** An agreed price per hour for this customer; left out = the setup's own price. */
  rate?: number;
  rate_reason?: string;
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
  reserved_for?: ReserveLabel;
  /** A pay link will be sent: the seat is given back if nobody pays within this many hours. */
  pay_link_minutes?: number;
}

export interface Upcoming {
  reservations: { id: string; tier_id: string; date: string; from: string; to: string; minutes: number | null; machine: string; setup: string; name: string | null; phone: string | null; reserved_for: ReserveLabel | null; paid: number; pay: { state: 'paying' | 'paid'; reference: string; amount: number; booking_id: string; started_at?: string | null } | null; ref?: string; link_expires_at?: string | null; ids: string[]; count: number }[];
  /** Paid Khelo bookings coming up that are not behind one of the café's own reservations. */
  bookings: { id: string; ref: string; date: string; from: string; to: string; minutes: number; setup: string; seats: number; name: string | null; phone: string | null; amount: number; status: string }[];
  events: { id: string; reason: string; show_public: boolean; date: string; from: string; to: string; setups: { name: string; machines: string; seats: number }[] }[];
}

export interface HoldBody {
  items: { tier_id: string; machine_nos?: number[] | null }[];
  date: string;
  from_time: string;
  to_time: string;
  reason: string;
  show_public: boolean;
}

const base = '/api/v1/owner/counter';

export interface MenuItem { id: string; name: string; price: number; category: 'food' | 'drinks' | 'other'; section?: string | null }
export interface KnownCustomer { name: string | null; phone: string | null; visits: number; last_visit: string }

export const counterApi = {
  floor: () => call<CounterFloor>(() => apiClient.get(`${base}/floor`)),
  day: (date?: string) => call<CounterDay>(() => apiClient.get(`${base}/day`, { params: date ? { date } : {} })),
  slots: (tier_id: string, machine_no: number, minutes: number, date?: string) =>
    call<SlotChip[]>(() => apiClient.get(`${base}/slots`, { params: { tier_id, machine_no, minutes, ...(date ? { date } : {}) } })),
  quote: (tier_id: string, minutes: number, controllers: number) =>
    call<{ price: number }>(() => apiClient.get(`${base}/quote`, { params: { tier_id, minutes, controllers } })),
  payLink: (id: string, minutes: number | null) => call<{ id: string; expires_at: string | null }>(() => apiClient.post(`${base}/sessions/${id}/pay-link`, minutes ? { minutes } : {})),
  cancelPayLink: (id: string, keep: boolean) => call<{ id: string; released: boolean }>(() => apiClient.post(`${base}/sessions/${id}/pay-link/cancel`, { keep })),
  start: (b: StartBody) => call<{ id: string; status: string }>(() => apiClient.post(`${base}/sessions`, b)),
  begin: (id: string) => call<unknown>(() => apiClient.post(`${base}/sessions/${id}/begin`)),
  /** minutes > 0 adds time, minutes < 0 takes accidental time back off. */
  leaveBy: (id: string, body: { at?: string; minutes?: number }) => call<{ leave_by: string | null }>(() => apiClient.post(`${base}/sessions/${id}/leave-by`, body)),
  extend: (id: string, minutes = 30) => call<{ to: string; planned_minutes: number; bill: number; paid: number; overpaid: number }>(() => apiClient.post(`${base}/sessions/${id}/extend`, { minutes })),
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
  /** Owner only. Moves a playing Khelo customer's end time. The money is a Counter sale, never taken through Khelo. */
  extendKhelo: (bookingId: string, b: { minutes: number; amount?: number; mode?: Mode }) =>
    call<{ id: string; to: string; sale_id: string | null }>(() => apiClient.post(`${base}/khelo/${bookingId}/extend`, b)),
  removeSale: (id: string) => call<unknown>(() => apiClient.delete(`${base}/sales/${id}`)),
  setMachineWorking: (tierId: string, no: number, working: boolean) =>
    call<{ no: number; label: string; working: boolean }>(() => apiClient.patch(`${base}/setups/${tierId}/machines/${no}/working`, { working })),
  alerts: () => call<{ bookings: NewBooking[]; clashes: SeatClash[] }>(() => apiClient.get(`${base}/alerts`)),
  closeDay: (b: { counted_cash: number; note?: string; date?: string; accept_unpaid?: boolean }) =>
    call<{ expected_cash: number; counted_cash: number; difference: number }>(() => apiClient.post(`${base}/close`, b)),
  upcoming: () => call<Upcoming>(() => apiClient.get(`${base}/upcoming`)),
  hold: (b: HoldBody) => call<{ id: string; online_seats_blocked: Record<string, number> }>(() => apiClient.post(`${base}/holds`, b)),
  dropHold: (id: string) => call<unknown>(() => apiClient.delete(`${base}/holds/${id}`)),
  renameMachine: (tierId: string, no: number, name: string) => call<{ no: number; label: string }>(() => apiClient.patch(`${base}/setups/${tierId}/machines/${no}`, { name })),
  customer: (phone: string) => call<{ found: boolean; name?: string | null; visits?: number; last_visit?: string }>(() => apiClient.get(`${base}/customer`, { params: { phone } })),
  menu: () => call<{ items: MenuItem[] }>(() => apiClient.get(`${base}/menu`)),
  customers: (q: string) => call<{ customers: KnownCustomer[] }>(() => apiClient.get(`${base}/customers`, { params: { q } })),
  menuSave: (b: { name: string; price: number; category: MenuItem['category']; section?: string | null }, id?: string) =>
    call<MenuItem>(() => (id ? apiClient.patch(`${base}/menu/${id}`, b) : apiClient.post(`${base}/menu`, b))),
  menuDrop: (id: string) => call<unknown>(() => apiClient.delete(`${base}/menu/${id}`)),
  rename: (tierId: string, name: string) => call<{ name: string }>(() => apiClient.patch(`${base}/setups/${tierId}`, { name })),
  checkin: (bookingId: string) => call<unknown>(() => apiClient.post(`/api/v1/owner/bookings/${bookingId}/checkin`, { method: 'manual' })),
};

/** A readable message from a failed call (the API sends plain-language reasons). */
export type NewBooking = { id: string; ref: string; date: string; from: string; to: string; setup: string; seats: number; name: string | null; phone: string | null; amount: number; checked_in: boolean };
export type SeatClash = { booking_id: string; ref: string; name: string | null; setup: string; from: string; seats: number; machines: string[] };

export function counterErrorCode(e: unknown): string | undefined {
  return (e as { response?: { data?: { error?: { code?: string } } } })?.response?.data?.error?.code;
}

export function counterError(e: unknown): string {
  const any = e as { message?: string; response?: { data?: { error?: { message?: string }; detail?: unknown } } };
  const m = any?.response?.data?.error?.message;
  if (m) return m;
  const d = any?.response?.data?.detail;
  if (typeof d === 'string') return d;
  return any?.message || 'Something went wrong. Try again.';
}
