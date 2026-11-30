'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Monitor, Gamepad2, Plus, Trash2, Check } from 'lucide-react';
import { Button } from '@/components/ui';
import { getLeadSetups, patchLeadCafe, saveLeadSetups, type LeadSetup, type SetupKind } from '@/lib/api/leadRequests';

const KINDS: { value: SetupKind; label: string }[] = [
  { value: 'pc', label: 'Gaming PC' },
  { value: 'ps5', label: 'PS5' },
  { value: 'ps4', label: 'PS4' },
  { value: 'xbox', label: 'Xbox' },
  { value: 'vr', label: 'VR' },
  { value: 'other', label: 'Other' },
];
const DEFAULT_NAME: Record<SetupKind, string> = { pc: 'Gaming PC', ps5: 'PS5', ps4: 'PS4', xbox: 'Xbox', vr: 'VR', other: 'Setup' };

const input = 'mt-1 min-h-[44px] w-full min-w-0 rounded-xl border border-border bg-card px-3 text-body font-normal';
const lab = 'block min-w-0 text-caption font-semibold text-text-primary';

type Row = LeadSetup & { key: string };
let counter = 0;
const newKey = () => `n${++counter}`;

/**
 * What the café has, typed in right after the phone call. Players then see these setups on the café page
 * and can tap one to ask us to check a slot. Prices are the café's own.
 */
export function SetupsEditor({ cafeId, confirmed, onSaved }: { cafeId: string; confirmed: boolean; onSaved?: (confirmed: boolean) => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'lead-setups', cafeId], queryFn: () => getLeadSetups(cafeId) });
  const [rows, setRows] = useState<Row[]>([]);
  const [open, setOpen] = useState('');
  const [close, setClose] = useState('');
  const [confirm, setConfirm] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!q.data) return;
    setRows(q.data.setups.map((s) => ({ ...s, key: s.id })));
    setOpen(q.data.openingTime ?? '');
    setClose(q.data.closingTime ?? '');
  }, [q.data]);

  const patch = (k: string, p: Partial<LeadSetup>) => {
    setSaved(false);
    setRows((rs) => rs.map((r) => (r.key === k ? { ...r, ...p } : r)));
  };
  const add = (kind: SetupKind) => {
    setSaved(false);
    setRows((rs) => [...rs, { key: newKey(), name: DEFAULT_NAME[kind], kind, pricePerHour: 0, seats: 1 }]);
  };

  const save = useMutation({
    mutationFn: async () => {
      const bad = rows.find((r) => !r.name.trim() || !(Number(r.pricePerHour) > 0) || !(Number(r.seats) >= 1));
      if (bad) throw new Error('Every setup needs a name, a price above 0 and at least 1 seat.');
      if (!!open !== !!close) throw new Error('Fill both the opening and the closing time, or neither.');
      const body = {
        setups: rows.map((r) => {
          const { key: _unused, ...s } = r;
          void _unused;
          return { ...s, pricePerHour: Number(s.pricePerHour), seats: Number(s.seats), refreshRateHz: s.refreshRateHz ? Number(s.refreshRateHz) : null };
        }),
        ...(open && close ? { openingTime: open, closingTime: close } : {}),
      };
      const res = await saveLeadSetups(cafeId, body);
      if (confirm && rows.length > 0) await patchLeadCafe(cafeId, { rigsConfirmed: true });
      return res;
    },
    onSuccess: (res) => {
      setError(null);
      setSaved(true);
      qc.setQueryData(['admin', 'lead-setups', cafeId], res);
      qc.invalidateQueries({ queryKey: ['admin', 'lead-desk'] });
      qc.invalidateQueries({ queryKey: ['admin', 'booking-soon'] });
      onSaved?.(confirm && rows.length > 0);
    },
    onError: (e) => setError((e as Error).message),
  });

  if (q.isLoading) return <p className="text-caption text-text-secondary">Loading setups…</p>;
  if (q.isError) return <p role="alert" className="text-caption text-error">{(q.error as Error).message}</p>;

  return (
    <div className="flex flex-col gap-3">
      {rows.length === 0 && (
        <p className="rounded-xl bg-surface px-3 py-3 text-caption text-text-secondary">
          No setups yet. After the call, add what they told you (for example 10 gaming PCs at ₹120 and 2 PS5 at ₹200). Players will see them and can ask for a slot.
        </p>
      )}

      {rows.map((r) => {
        const isPc = r.kind === 'pc';
        const Icon = isPc ? Monitor : Gamepad2;
        return (
          <div key={r.key} className="rounded-2xl border border-border bg-card p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-body font-bold text-text-primary">
                <Icon className="h-4 w-4 text-text-secondary" aria-hidden />
                {KINDS.find((k) => k.value === r.kind)?.label}
              </span>
              <button
                type="button"
                onClick={() => {
                  setSaved(false);
                  setRows((rs) => rs.filter((x) => x.key !== r.key));
                }}
                aria-label={`Remove ${r.name}`}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-error hover:bg-error/10"
              >
                <Trash2 className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))]">
              <label className={`${lab} col-span-2 sm:col-span-1 sm:min-w-[12rem]`}>
                Name players see
                <input value={r.name} maxLength={100} onChange={(e) => patch(r.key, { name: e.target.value })} className={input} />
              </label>
              <label className={lab}>
                Price per hour (₹)
                <input type="number" inputMode="numeric" min={1} value={r.pricePerHour || ''} onChange={(e) => patch(r.key, { pricePerHour: Number(e.target.value) })} className={input} />
              </label>
              <label className={lab}>
                How many
                <input type="number" inputMode="numeric" min={1} value={r.seats || ''} onChange={(e) => patch(r.key, { seats: Number(e.target.value) })} className={input} />
              </label>
              {isPc && (
                <>
                  <label className={lab}>
                    Graphics card
                    <input value={r.gpu ?? ''} onChange={(e) => patch(r.key, { gpu: e.target.value })} placeholder="RTX 4060" className={input} />
                  </label>
                  <label className={lab}>
                    Processor
                    <input value={r.cpu ?? ''} onChange={(e) => patch(r.key, { cpu: e.target.value })} placeholder="i5-12400F" className={input} />
                  </label>
                  <label className={lab}>
                    Screen Hz
                    <input type="number" inputMode="numeric" value={r.refreshRateHz ?? ''} onChange={(e) => patch(r.key, { refreshRateHz: e.target.value ? Number(e.target.value) : null })} placeholder="144" className={input} />
                  </label>
                  <label className={lab}>
                    RAM
                    <input value={r.ram ?? ''} onChange={(e) => patch(r.key, { ram: e.target.value })} placeholder="16GB" className={input} />
                  </label>
                </>
              )}
            </div>
          </div>
        );
      })}

      <div className="flex flex-wrap gap-2" role="group" aria-label="Add a setup">
        {KINDS.map((k) => (
          <button
            key={k.value}
            type="button"
            onClick={() => add(k.value)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-dashed border-primary/50 px-3.5 text-caption font-bold text-primary-dark hover:bg-primary/5"
          >
            <Plus className="h-4 w-4" aria-hidden /> {k.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:max-w-sm">
        <label className={lab}>
          Opens
          <input type="time" value={open} onChange={(e) => { setSaved(false); setOpen(e.target.value); }} className={`${input} appearance-none text-left`} />
        </label>
        <label className={lab}>
          Closes
          <input type="time" value={close} onChange={(e) => { setSaved(false); setClose(e.target.value); }} className={`${input} appearance-none text-left`} />
        </label>
      </div>

      <label className="flex items-start gap-3 text-caption text-text-primary">
        <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} className="mt-0.5 h-5 w-5 flex-none" />
        <span>
          <b>The café told me these on the phone.</b> Players then see “Confirmed by phone” and the café&apos;s own price{confirmed ? ' (already marked)' : ''}.
        </span>
      </label>

      {error && <p role="alert" className="rounded-xl bg-error/10 px-3 py-2 text-caption text-error">{error}</p>}
      <div className="flex items-center gap-3">
        <Button onClick={() => save.mutate()} isLoading={save.isPending}>Save setups</Button>
        {saved && (
          <span role="status" className="inline-flex items-center gap-1 text-caption font-bold text-success">
            <Check className="h-4 w-4" aria-hidden /> Saved. Players can see it now.
          </span>
        )}
      </div>
    </div>
  );
}
