'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bell, BellOff, Check, MoreVertical, PlusSquare, Share, Smartphone } from 'lucide-react';
import { BottomSheet, Button } from '@/components/ui';
import { apiClient } from '@/lib/api/client';
import { cn } from '@/lib/cn';
import { disablePush, enablePush, pushStateHelp, resolvePushState, resyncPushSubscription, type PushState } from '@/lib/alerts/subscribe';
import { canPromptInstall, detectPlatform, isInstalled, promptInstall, subscribeInstall, type InstallPlatform } from '@/lib/pwa/install';

const STEP = 'flex items-start gap-3 text-body text-text-primary';
const NUM = 'flex h-7 w-7 flex-none items-center justify-center rounded-full bg-primary/10 text-caption font-bold text-primary-dark';

function Steps({ platform }: { platform: InstallPlatform }) {
  if (platform === 'ios') {
    return (
      <ol className="flex flex-col gap-4">
        <li className={STEP}><span className={NUM}>1</span><span>Open KHEL-O in <b>Safari</b>. Other iPhone browsers hide the option.</span></li>
        <li className={STEP}><span className={NUM}>2</span><span>Tap the <b>Share</b> button <Share className="inline h-4 w-4 align-[-2px]" aria-hidden /> at the bottom of the screen.</span></li>
        <li className={STEP}><span className={NUM}>3</span><span>Scroll down and tap <b>Add to Home Screen</b> <PlusSquare className="inline h-4 w-4 align-[-2px]" aria-hidden />, then <b>Add</b>.</span></li>
        <li className={STEP}><span className={NUM}>4</span><span>Open KHEL-O from the new icon. Notifications on iPhone only work from that icon.</span></li>
      </ol>
    );
  }
  if (platform === 'android') {
    return (
      <ol className="flex flex-col gap-4">
        <li className={STEP}><span className={NUM}>1</span><span>Open KHEL-O in <b>Chrome</b>.</span></li>
        <li className={STEP}><span className={NUM}>2</span><span>Tap the menu <MoreVertical className="inline h-4 w-4 align-[-2px]" aria-hidden /> at the top right.</span></li>
        <li className={STEP}><span className={NUM}>3</span><span>Tap <b>Install app</b> (or <b>Add to Home screen</b>), then <b>Install</b>.</span></li>
      </ol>
    );
  }
  return (
    <ol className="flex flex-col gap-4">
      <li className={STEP}><span className={NUM}>1</span><span>On a computer, use <b>Chrome</b> or <b>Edge</b>.</span></li>
      <li className={STEP}><span className={NUM}>2</span><span>Click the install icon at the right end of the address bar, then <b>Install</b>.</span></li>
      <li className={STEP}><span className={NUM}>3</span><span>On a phone, open this page on your phone to get the Android or iPhone steps.</span></li>
    </ol>
  );
}

/** Profile card: put KHEL-O on the home screen, and switch notifications on or off. */
export function AppInstallAndAlerts() {
  const [platform, setPlatform] = useState<InstallPlatform>('desktop');
  const [installed, setInstalled] = useState(false);
  const [canPrompt, setCanPrompt] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [push, setPush] = useState<PushState>('unsupported');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setPlatform(detectPlatform());
    setInstalled(isInstalled());
    setCanPrompt(canPromptInstall());
    resolvePushState().then(setPush);
    return subscribeInstall(() => {
      setCanPrompt(canPromptInstall());
      setInstalled(isInstalled());
    });
  }, []);

  useEffect(() => {
    // Heals a browser subscription whose server row was pruned.
    if (push === 'granted') resyncPushSubscription().catch(() => {});
  }, [push]);

  const install = useCallback(async () => {
    if (canPromptInstall()) {
      const ok = await promptInstall();
      if (ok) setInstalled(true);
      return;
    }
    setSheet(true);
  }, []);

  const toggle = async () => {
    setMsg(null);
    if (push === 'needs-install') {
      setSheet(true);
      return;
    }
    setBusy(true);
    try {
      if (push === 'granted') {
        await disablePush();
        setPush(await resolvePushState());
        setMsg({ ok: true, text: 'Notifications are off on this device.' });
      } else {
        const r = await enablePush();
        if (r === 'granted') {
          setPush('granted');
          setMsg({ ok: true, text: 'Notifications are on. You will hear about bookings, reminders and challenges.' });
        } else if (r === 'denied') {
          setPush('denied');
        } else if (r === 'unconfigured') {
          setMsg({ ok: false, text: 'Notifications are not switched on for this server yet. Please contact support.' });
        } else {
          setPush(await resolvePushState());
        }
      }
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message || 'Could not change notifications. Please try again.' });
    } finally {
      setBusy(false);
    }
  };

  const sendTest = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await apiClient.post('/api/v1/notifications/push/test');
      setMsg({ ok: true, text: 'Test sent. It should arrive in a few seconds.' });
    } catch {
      setMsg({ ok: false, text: 'Could not send the test. Try turning notifications off and on again.' });
    } finally {
      setBusy(false);
    }
  };

  const on = push === 'granted';
  const blocked = push === 'denied' || push === 'unsupported';

  return (
    <div className="flex flex-col divide-y divide-border">
      <div className="flex items-center justify-between gap-3 p-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <Smartphone className="h-4 w-4 flex-none text-text-secondary" aria-hidden />
          <div className="min-w-0">
            <p className="text-body font-semibold text-text-primary">{installed ? 'KHEL-O is on your home screen' : 'Add KHEL-O to your home screen'}</p>
            {!installed && <p className="text-caption text-text-secondary">One tap to open, like an app. Works on Android and iPhone.</p>}
          </div>
        </div>
        {installed ? (
          <span className="flex flex-none items-center gap-1 text-caption font-bold text-success-dark"><Check className="h-4 w-4" aria-hidden /> Installed</span>
        ) : (
          <Button size="sm" onClick={install} className="flex-none">{canPrompt ? 'Install' : 'How to'}</Button>
        )}
      </div>

      <div className="flex flex-col gap-2 p-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {on ? <Bell className="h-4 w-4 flex-none text-primary" aria-hidden /> : <BellOff className="h-4 w-4 flex-none text-text-secondary" aria-hidden />}
            <div className="min-w-0">
              <p id="notif-label" className="text-body font-semibold text-text-primary">Notifications</p>
              <p className="text-caption text-text-secondary">Booking confirmations, session reminders, challenge and GTA 6 updates.</p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={on}
            aria-labelledby="notif-label"
            disabled={busy || blocked}
            onClick={toggle}
            className={cn(
              'relative inline-flex h-8 w-14 flex-none items-center rounded-full border border-transparent transition-colors disabled:opacity-50',
              on ? 'bg-success' : 'bg-border',
            )}
          >
            <span className={cn('inline-block h-6 w-6 rounded-full bg-white shadow transition-transform', on ? 'translate-x-7' : 'translate-x-1')} />
          </button>
        </div>
        {(push === 'needs-install' || blocked) && <p className="pl-7 text-caption text-text-secondary">{pushStateHelp(push)}</p>}
        {push === 'needs-install' && <button type="button" onClick={() => setSheet(true)} className="self-start pl-7 text-caption font-bold text-primary-dark">Show me how</button>}
        {on && <button type="button" disabled={busy} onClick={sendTest} className="self-start pl-7 text-caption font-bold text-primary-dark disabled:opacity-50">Send me a test notification</button>}
        {msg && <p role="status" className={cn('pl-7 text-caption', msg.ok ? 'text-text-secondary' : 'text-error')}>{msg.text}</p>}
      </div>

      <BottomSheet isOpen={sheet} onClose={() => setSheet(false)} title="Add KHEL-O to your home screen" description={platform === 'ios' ? 'On iPhone and iPad' : platform === 'android' ? 'On Android' : 'On a computer'}>
        <div className="flex flex-col gap-5 pb-2">
          <Steps platform={platform} />
          {platform !== 'ios' && (
            <details className="rounded-xl bg-surface px-3 py-2 text-caption text-text-secondary">
              <summary className="cursor-pointer font-semibold text-text-primary">Using an iPhone?</summary>
              <div className="pt-3"><Steps platform="ios" /></div>
            </details>
          )}
          {platform !== 'android' && (
            <details className="rounded-xl bg-surface px-3 py-2 text-caption text-text-secondary">
              <summary className="cursor-pointer font-semibold text-text-primary">Using Android?</summary>
              <div className="pt-3"><Steps platform="android" /></div>
            </details>
          )}
        </div>
      </BottomSheet>
    </div>
  );
}
