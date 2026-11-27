'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { BellRing, Bell, X } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/api/client';
import { enablePush, getPushState, pushStateHelp, resolvePushState, resyncPushSubscription, type PushState } from '@/lib/alerts/subscribe';

type Item = { id: string; title: string; message: string; link?: string | null; isRead?: boolean; is_read?: boolean; createdAt?: string; created_at?: string };

function ago(iso?: string): string {
  if (!iso) return '';
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} hr ago`;
  return `${Math.round(m / 1440)} d ago`;
}

/** One place that knows whether this phone can get alerts, and can fix it. */
function useAlerts() {
  const qc = useQueryClient();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const refresh = () => {
    // Never leave it blank: show the quick answer first, then the checked one.
    setState((cur) => cur ?? getPushState());
    resolvePushState().then((s) => {
      setState(s);
      if (s === 'granted') resyncPushSubscription().then(() => qc.invalidateQueries({ queryKey: ['admin-push-status'] })).catch(() => undefined);
    });
  };
  useEffect(refresh, []); // eslint-disable-line react-hooks/exhaustive-deps

  const status = useQuery({
    queryKey: ['admin-push-status'],
    queryFn: async () => (await apiClient.get('/api/v1/notifications/push/status')).data as { devices: number; configured: boolean },
    refetchInterval: 30_000,
  });

  const turnOn = async () => {
    setBusy(true);
    setNote(null);
    try {
      const r = await enablePush();
      if (r === 'granted') {
        setState('granted');
        setNote('Alerts are on. Tap "Send a test alert" to hear it.');
        await qc.invalidateQueries({ queryKey: ['admin-push-status'] });
      } else if (r === 'denied') setState('denied');
      else setNote(r === 'unconfigured' ? 'Alerts are not set up on this server.' : pushStateHelp(getPushState()) || 'This phone cannot receive alerts.');
    } catch (e) {
      setNote(e instanceof Error && e.message ? e.message : 'Could not turn on alerts. Close the app, reopen it and try again.');
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    setNote(null);
    try {
      const r = (await apiClient.post('/api/v1/notifications/push/test')).data as { sent: number };
      setNote(r.sent > 0 ? 'Sent. You should see a banner and hear a sound in a few seconds.' : 'No device is registered yet. Tap "Turn on alerts" first.');
    } catch {
      setNote('Could not send the test. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const devices = status.data?.devices ?? 0;
  const on = state === 'granted' && devices > 0;
  return { state, busy, note, turnOn, test, devices, on };
}

const btn = 'btn-depth min-h-[44px] rounded-xl px-4 text-body font-bold disabled:opacity-60';

function Controls({ a }: { a: ReturnType<typeof useAlerts> }) {
  const help = a.state ? pushStateHelp(a.state) : '';
  return (
    <div className="flex flex-col gap-2">
      {help && <p className="text-caption text-text-secondary">{help}</p>}
      {a.note && <p className="text-caption font-semibold text-text-primary" role="status">{a.note}</p>}
      <div className="flex flex-wrap gap-2">
        {!a.on && a.state !== 'denied' && a.state !== 'needs-install' && a.state !== 'unsupported' && (
          <button type="button" onClick={a.turnOn} disabled={a.busy} className={`${btn} bg-primary text-white`}>
            {a.busy ? 'Turning on…' : 'Turn on alerts'}
          </button>
        )}
        {a.devices > 0 && (
          <button type="button" onClick={a.test} disabled={a.busy} className={`${btn} bg-secondary text-white`}>
            Send a test alert
          </button>
        )}
      </div>
    </div>
  );
}

/** Always on screen: says plainly whether this phone gets alerts, and how to fix it. */
export function AdminAlertsStrip() {
  const a = useAlerts();
  if (a.state === null) return null;
  if (a.on) {
    return (
      <p className="mb-3 flex items-center gap-2 rounded-xl bg-success/10 px-3 py-2 text-caption font-semibold text-text-primary">
        <BellRing className="h-4 w-4 text-success" aria-hidden /> Alerts are on for this phone ({a.devices} {a.devices === 1 ? 'device' : 'devices'}).
      </p>
    );
  }
  return (
    <div className="mb-4 flex items-start gap-3 rounded-2xl bg-card p-3 shadow-sm ring-1 ring-primary/40 lg:mt-8">
      <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-primary/10 text-primary">
        <BellRing className="h-5 w-5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-body-emphasis font-bold text-text-primary">Alerts are OFF on this phone</p>
        <p className="mb-2 text-caption text-text-secondary">Turn them on to get a banner and sound for every payment, slot request and sign-up.</p>
        <Controls a={a} />
      </div>
    </div>
  );
}

/** Bell in the top bar with the inbox of every alert, newest first. */
export function AdminAlertsBell() {
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const a = useAlerts();
  const list = useQuery({
    queryKey: ['admin-alerts-list'],
    queryFn: async () => (await apiClient.get('/api/v1/notifications', { params: { limit: 30 } })).data as { items: Item[]; unread_count?: number; unreadCount?: number },
    refetchInterval: 20_000,
    refetchOnWindowFocus: true,
  });
  const unread = list.data?.unread_count ?? list.data?.unreadCount ?? 0;
  const items = list.data?.items ?? [];

  const openPanel = () => {
    setOpen(true);
    apiClient.post('/api/v1/notifications/mark-all-read').then(() => qc.invalidateQueries({ queryKey: ['admin-alerts-list'] })).catch(() => undefined);
  };

  return (
    <>
      <button
        type="button"
        onClick={openPanel}
        aria-label={unread ? `Alerts, ${unread} new` : 'Alerts'}
        className="relative flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg text-white/85 hover:bg-white/10"
      >
        <Bell className="h-5 w-5" aria-hidden />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full bg-primary px-1 text-center text-[11px] font-bold leading-[18px] text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="fixed inset-0 z-modal flex flex-col bg-surface" role="dialog" aria-label="Alerts">
          <div className="flex h-12 flex-none items-center gap-2 border-b border-border bg-card px-4 pt-[env(safe-area-inset-top,0px)]">
            <span className="flex-1 font-heading text-body-emphasis font-bold text-text-primary">Alerts</span>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close alerts" className="flex h-9 w-9 items-center justify-center rounded-lg text-text-primary hover:bg-surface">
              <X className="h-5 w-5" aria-hidden />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-4 pb-[calc(2rem+env(safe-area-inset-bottom,0px))] pt-4">
            <div className="mb-4 rounded-2xl bg-card p-3 ring-1 ring-border">
              <p className="mb-2 text-body-emphasis font-bold text-text-primary">
                {a.on ? `Alerts are on (${a.devices} ${a.devices === 1 ? 'device' : 'devices'})` : 'Alerts are OFF on this phone'}
              </p>
              <Controls a={a} />
            </div>
            {items.length === 0 ? (
              <p className="py-8 text-center text-body text-text-secondary">Nothing yet. Payments, slot requests and sign-ups will show up here.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {items.map((n) => (
                  <li key={n.id}>
                    <Link
                      href={n.link || '/admin'}
                      onClick={() => setOpen(false)}
                      className="block rounded-xl bg-card p-3 ring-1 ring-border hover:bg-surface"
                    >
                      <p className="text-body-emphasis font-bold text-text-primary">{n.title}</p>
                      <p className="text-caption text-text-secondary">{n.message}</p>
                      <p className="mt-1 text-[11px] text-text-secondary">{ago(n.createdAt ?? n.created_at)}</p>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </>
  );
}
