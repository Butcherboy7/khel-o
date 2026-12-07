import type { CounterDay, DayRow } from '@/lib/api/counter';

/**
 * Builds a clone of the café's own "HYD DAY SHEET" workbook from one day of the Counter.
 * Sheet names, header text and cell formats were copied from the real file (quirks included: the leading
 * space in " PS5", the trailing spaces in "PC ", "SIM NO " and "CONTROLLER ", and the PS5 date header that is
 * literally "z"). The Day Sheet's PC / PS5 / Hado / SIM columns are formulas over each sheet's DUE column by
 * exact date, so every session row carries a whole-number date. Only sales sheets are written, never the
 * sheets that hold passwords or bank details.
 */

const SHEETS = [
  { key: 'day', name: 'Day Sheet 2026 -2027', headers: ['DATE', 'PC', 'PS5', 'FOOD', 'Beverage', 'Hado', 'Kidszone', 'SIM', 'EVENT', 'Zolives', 'UPI', 'CASH', 'CASH(E)', 'upi(E)', 'COMMENTS', 'TOTAL SALES', 'CASH SHORTAGE'] },
  { key: 'book', name: 'XQZ Customer Booking', headers: ['Date', 'Name', 'Contact Number', 'Time', 'Contact number', 'To', 'Hours', 'Setup', 'Machine', 'Amount', 'Paid by', 'Status', 'Source'] },
  { key: 'pc', name: 'PC ', headers: ['DATE', 'ID', 'PC NO', 'PLAN / PACKAGE', 'IN TIME', 'OUT TIME', 'DUE'] },
  { key: 'sim', name: 'Simulator', headers: ['DATE', 'ID', 'SIM NO ', 'HOURS', 'IN TIME', 'OUT TIME', 'DUE', 'MODE', 'COLLECTED', 'SESSION'] },
  { key: 'ps5', name: ' PS5', headers: ['z', 'ID', 'PS', 'Daypass', 'HOURS', 'IN TIME', 'OUT TIME', 'DUE', 'MODE', 'COLLECTED', 'SESSION', 'CONTROLLER '] },
  { key: 'hado', name: 'Hado', headers: ['DATE', 'ID', 'HOURS', 'IN TIME', 'OUT TIME', 'DUE', 'MODE', 'COLLECTED', 'SESSION', 'PLAYER'] },
  // Anything that is not a PC, PS5, simulator or VR (Xbox, pool table, bowling lane...): its own sheet, so no rupee falls out of the day.
  { key: 'other', name: 'Other', headers: ['DATE', 'ID', 'SETUP', 'MACHINE', 'HOURS', 'IN TIME', 'OUT TIME', 'DUE', 'MODE', 'COLLECTED', 'SESSION'] },
];

const F = { d1: 'm/d/yy', d2: 'm/d/yyyy', tin: 'h:mm AM/PM', tout: 'h":"mm"  "AM/PM', dbook: 'dd-mm-yyyy' };

type Cell = { t: 'n' | 's' | 'b'; v: number | string | boolean; z?: string; f?: string } | null;

const serialDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000);
};
const cD = (iso: string, z: string): Cell => ({ t: 'n', v: serialDate(iso), z });
const cT = (hhmm: string | null, z = F.tin): Cell => {
  if (!hhmm) return null;
  const [h, m] = hhmm.split(':').map(Number);
  return { t: 'n', v: (h * 60 + m) / 1440, z };
};
const cB = (b: boolean): Cell => ({ t: 'b', v: b });
const cN = (n: number, z = 'General'): Cell => ({ t: 'n', v: n, z });
const cS = (s: string | null | undefined): Cell => (s == null || s === '' ? null : { t: 's', v: String(s) });
const r2 = (x: number) => Math.round(x * 100) / 100;

function modeName(r: DayRow, pc: boolean): string | null {
  if (r.source === 'khelo') return 'Khelo';
  const entries = Object.entries(r.by_mode || {}).filter(([, v]) => v > 0);
  if (!entries.length) return null;
  entries.sort((a, b) => b[1] - a[1]);
  const best = entries[0][0];
  return best === 'cash' ? 'Cash' : best === 'upi' ? (pc ? 'Upi' : 'UPI') : 'Card';
}
const planName = (r: DayRow) => {
  if (r.session_kind === 'day') return 'Day pass';
  if (r.session_kind === 'open') return 'Open';
  const h = r.minutes / 60;
  return `${r2(h)}${h === 1 ? ' Hour' : ' Hours'}`;
};
const machineNo = (label: string | null) => {
  const m = (label || '').match(/(\d+)\s*$/);
  return m ? Number(m[1]) : null;
};
const phoneNum = (p: string | null) => {
  const d = (p || '').replace(/\D/g, '');
  return d ? Number(d) : null;
};

export function buildRows(day: CounterDay, countedCash: number | null) {
  const rows: Record<string, Cell[][]> = { pc: [], sim: [], ps5: [], hado: [], other: [], book: [] };
  const due: Record<string, number> = { pc: 0, sim: 0, ps5: 0, hado: 0, other: 0 };
  const date = day.date;
  for (const r of day.rows) {
    const key = r.setup_key in due ? r.setup_key : 'other';
    const hrs = r2(r.minutes / 60);
    const nm = cS(r.name);
    const mode = cS(modeName(r, false));
    const coll = r.source === 'khelo' || r.owes <= 0;
    const ended = r.status === 'finished' || r.status === 'completed' || r.source === 'khelo';
    if (key in due) due[key] += r.amount;
    if (key === 'ps5') rows.ps5.push([cD(date, F.d1), nm, cS(r.machine), cB(r.session_kind === 'day'), cN(hrs), cT(r.from), cT(r.to, F.tout), cN(r.amount), mode, cB(coll), cB(ended), cN(r.controllers || 1)]);
    else if (key === 'pc') rows.pc.push([cD(date, F.d2), nm, machineNo(r.machine) == null ? null : cN(machineNo(r.machine) as number), cS(planName(r)), cT(r.from), cT(r.to), cN(r.amount), cS(modeName(r, true))]);
    else if (key === 'sim') rows.sim.push([cD(date, F.d1), nm, cS(r.machine ? `SIM${machineNo(r.machine) ?? ''}` : null), cN(hrs), cT(r.from), cT(r.to, F.tout), cN(r.amount), mode, cB(coll), cB(ended)]);
    else if (key === 'other') rows.other.push([cD(date, F.d1), nm, cS(r.setup), cS(r.machine), cN(hrs), cT(r.from), cT(r.to, F.tout), cN(r.amount), mode, cB(coll), cB(ended)]);
    else if (key === 'hado') rows.hado.push([cD(date, F.d1), nm, cN(hrs), cT(r.from), cT(r.to), cN(r.amount, '#,##0.00'), mode, cB(coll), cB(ended), cN(r.controllers || 1)]);
    const label = r.source === 'khelo' ? 'Paid on Khelo' : r.modes.length ? r.modes.map((m) => m[0].toUpperCase() + m.slice(1)).join(' + ') : r.status === 'held' ? 'Held' : 'Not paid yet';
    const status = r.status === 'playing' ? 'Playing' : r.status === 'held' ? 'Held for later' : r.source === 'khelo' ? 'Booked on Khelo' : r.owes > 0 ? 'Not paid yet' : 'Done';
    const ph = phoneNum(r.phone);
    rows.book.push([cD(date, F.dbook), nm, ph ? cN(ph) : null, cT(r.from), null, cT(r.to), cN(hrs), cS(r.setup), cS(r.machine || 'Any ' + r.setup), cN(r.amount), cS(label), cS(status), cS(r.source === 'khelo' ? 'Khelo' : 'Walk-in')]);
  }
  const t = day.tally;
  const food = day.sales.filter((s) => s.category !== 'drinks').reduce((a, s) => a + s.amount, 0);
  const bev = day.sales.filter((s) => s.category === 'drinks').reduce((a, s) => a + s.amount, 0);
  const other = day.sales.filter((s) => s.category === 'other').reduce((a, s) => a + s.amount, 0);
  const digital = t.upi + t.card + t.khelo;
  const cash = countedCash == null ? t.cash : countedCash;
  const total = due.pc + due.ps5 + due.hado + due.sim + due.other + food + bev;
  const notes: string[] = [];
  if (t.khelo) notes.push(`Khelo online ₹${t.khelo} is included in UPI.`);
  if (other) notes.push(`Food includes other sales ₹${other}.`);
  if (due.other) notes.push(`Other setups ₹${due.other} (see the Other sheet) are in the total.`);
  const dayRow: Cell[] = [
    cD(date, F.d2),
    { t: 'n', v: due.pc, f: "SUMIF('PC '!$A:$A,A2,'PC '!$G:$G)" }, { t: 'n', v: due.ps5, f: "SUMIF(' PS5'!$A:$A,A2,' PS5'!$H:$H)" }, cN(food), cN(bev),
    { t: 'n', v: due.hado, f: 'SUMIFS(Hado!$F:$F,Hado!$A:$A,A2)' }, cN(0), { t: 'n', v: due.sim, f: 'SUMIFS(Simulator!$G:$G,Simulator!$A:$A,A2)' }, cN(0), cN(0),
    cN(digital), cN(cash), null, null, cS(notes.join(' ')), { t: 'n', v: total, f: due.other ? 'SUM(B2:J2)+SUM(Other!$H:$H)' : 'SUM(B2:J2)' }, { t: 'n', v: total - digital - cash, f: 'P2-K2-L2-M2-N2' },
  ];
  return { map: { day: [dayRow], ...rows } as Record<string, Cell[][]>, total };
}

export async function downloadDayWorkbook(day: CounterDay, countedCash: number | null, venueName = '') {
  const XLSX = await import('xlsx');
  const { map } = buildRows(day, countedCash);
  const wb = XLSX.utils.book_new();
  for (const sp of SHEETS) {
    if (sp.key === 'other' && !(map.other || []).length) continue;   // only when the venue has such setups
    const clean = (venueName || '').replace(/[\\/?*[\]:]/g, '').trim().slice(0, 14).trim();
    const name = sp.key === 'book' ? (clean ? `${clean} Customer Booking` : 'Customer Booking') : sp.name;
    const ws = XLSX.utils.aoa_to_sheet([sp.headers.map((h) => ({ t: 's', v: h }))].concat((map[sp.key] || []) as never[][]));
    ws['!cols'] = sp.headers.map((h) => ({ wch: Math.max(11, h.length + 3) }));
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  XLSX.writeFile(wb, `KHELO-day-sheet-${day.date}.xlsx`);
}
