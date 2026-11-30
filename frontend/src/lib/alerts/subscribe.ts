import { apiClient } from '@/lib/api/client';

export type PushState =
  | 'unsupported'
  | 'needs-install'
  | 'default'
  | 'granted'
  | 'denied';

function isStandalone(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIOS(): boolean {
  return /iPad|iPhone|iPod/.test(window.navigator.userAgent);
}

export function getPushState(): PushState {
  if (typeof window === 'undefined') return 'unsupported';
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    // iOS delivers push only to a PWA added to the home screen; in plain Safari
    // PushManager is simply absent. Telling those users "unsupported" is wrong
    // and loses the channel — they need install instructions instead.
    return isIOS() && !isStandalone() ? 'needs-install' : 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  return 'default';
}

/**
 * Like getPushState(), but when Notification.permission is 'granted' it also
 * confirms a live browser-side subscription actually exists. Permission can
 * stay 'granted' while the underlying subscription is gone (a partial
 * enablePush() failure, a server-side prune, or VAPID key rotation) — in
 * that case we report 'default' so the UI offers a way to re-enable instead
 * of claiming alerts are on.
 */
export async function resolvePushState(): Promise<PushState> {
  const state = getPushState();
  if (state !== 'granted') return state;
  if (!('serviceWorker' in navigator)) return state;

  try {
    const registration = await readyRegistration();
    const subscription = await registration.pushManager.getSubscription();
    return subscription ? 'granted' : 'default';
  } catch {
    // No working service worker: alerts cannot arrive, so offer to set them up rather than claim they are on.
    return 'default';
  }
}

/** Why this phone cannot get alerts, in words an admin can act on. */
export function pushStateHelp(state: PushState): string {
  if (state === 'needs-install') return 'On iPhone, alerts only work from the KHEL-O icon on your Home Screen. In Safari tap Share, then Add to Home Screen, and open it from there.';
  if (state === 'unsupported') return 'This browser or iOS version cannot receive alerts. Update iOS to 16.4 or newer and open KHEL-O from the Home Screen icon.';
  if (state === 'denied') return 'Alerts are blocked. Open Settings, then Notifications, then KHEL-O, and allow them. Then reopen the app.';
  return '';
}

/** base64url VAPID key → Uint8Array, the only format subscribe() accepts. */
function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

/**
 * serviceWorker.ready never settles when nothing registered a worker, which left
 * the Turn on button stuck on "Turning on…". Register /sw.js ourselves if there
 * is no registration, and give up with a clear error instead of waiting forever.
 */
async function readyRegistration(): Promise<ServiceWorkerRegistration> {
  const timeout = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error('The app worker did not start. Close the app, reopen it and try again.')), 15000),
  );
  const go = async (): Promise<ServiceWorkerRegistration> => {
    // Admin pages and players use their own tiny push worker: the main app worker pre-caches
    // hundreds of files and was too slow to start on a phone, so alerts could never be switched on
    // ("The app worker did not start"). Players get a private scope so this never replaces the
    // main app worker. Owners keep the main worker, whose handler drives the in-app booking chime.
    const path = window.location.pathname;
    if (path.startsWith('/admin') || !path.startsWith('/owner')) {
      const scope = path.startsWith('/admin') ? '/admin/' : '/__push/';
      const reg = await navigator.serviceWorker.register('/push-sw.js', { scope });
      if (!reg.active) {
        const w = reg.installing || reg.waiting;
        await new Promise<void>((resolve) => {
          if (!w) return resolve();
          if (w.state === 'activated') return resolve();
          w.addEventListener('statechange', () => { if (w.state === 'activated') resolve(); });
        });
      }
      return reg;
    }
    const existing = await navigator.serviceWorker.getRegistration();
    if (!existing) await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    return navigator.serviceWorker.ready;
  };
  return Promise.race([go(), timeout]);
}

export async function enablePush(): Promise<
  'granted' | 'denied' | 'unsupported' | 'unconfigured'
> {
  const state = getPushState();
  if (state === 'unsupported' || state === 'needs-install') return 'unsupported';

  let publicKey: string;
  try {
    const res = await apiClient.get('/api/v1/notifications/push/vapid-key');
    publicKey = res.data.publicKey;
  } catch {
    // 503 — the server has no VAPID keys provisioned.
    return 'unconfigured';
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return 'denied';

  const registration = await readyRegistration();
  let subscription: PushSubscription;
  try {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
    });
  } catch (e) {
    // "Registration failed - push service error" is Brave (and some privacy browsers) blocking Google's push relay.
    const brave = typeof navigator !== 'undefined' && 'brave' in navigator;
    const msg = e instanceof Error ? e.message : '';
    if (brave || /push service/i.test(msg)) {
      throw new Error(
        brave
          ? 'Brave blocks desktop alerts by default. Open brave://settings/privacy, turn on "Use Google services for push messaging", restart Brave, then tap Turn on alerts again. Or use Chrome or Edge on this computer.'
          : 'This browser blocked the alert service. Try Chrome or Edge on this computer, or turn on its push messaging setting.',
      );
    }
    throw e;
  }

  const json = subscription.toJSON() as {
    endpoint: string;
    keys: { p256dh: string; auth: string };
  };

  await apiClient.post('/api/v1/notifications/push/subscribe', {
    endpoint: json.endpoint,
    keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
  });

  return 'granted';
}

/**
 * Re-POSTs the current live browser subscription to the server. The
 * subscribe endpoint is an idempotent upsert keyed on endpoint, so this is
 * safe to call whenever the owner shell mounts with a 'granted' state — it
 * heals the case where the browser subscription is alive but the server row
 * was pruned (e.g. after a 410 on a stale send).
 */
export async function resyncPushSubscription(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  const registration = await readyRegistration();
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return;

  const json = subscription.toJSON() as {
    endpoint: string;
    keys: { p256dh: string; auth: string };
  };

  await apiClient.post('/api/v1/notifications/push/subscribe', {
    endpoint: json.endpoint,
    keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
  });
}

export async function disablePush(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  const registration = await readyRegistration();
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return;

  const endpoint = subscription.endpoint;
  await subscription.unsubscribe();
  try {
    await apiClient.delete('/api/v1/notifications/push/unsubscribe', {
      data: { endpoint },
    });
  } catch {
    // The browser subscription is already gone, which is what the user asked
    // for. A stale server row will be pruned on its next 410.
  }
}
