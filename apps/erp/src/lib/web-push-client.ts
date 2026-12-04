'use client';

export type BrowserPushSupportStatus =
  | 'supported'
  | 'unsupported'
  | 'ios-needs-pwa';

export function getBrowserPushSupportStatus(): BrowserPushSupportStatus {
  if (typeof window === 'undefined') {
    return 'unsupported';
  }
  const hasApis =
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window;
  if (!hasApis) {
    const ua = navigator.userAgent.toLowerCase();
    const isIos = /iphone|ipad|ipod/.test(ua);
    const isStandalone =
      window.matchMedia?.('(display-mode: standalone)')?.matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (isIos && !isStandalone) {
      return 'ios-needs-pwa';
    }
    return 'unsupported';
  }
  return 'supported';
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function ensureNotificationServiceWorker(): Promise<ServiceWorkerRegistration> {
  const registration = await navigator.serviceWorker.register('/sw.js', {
    scope: '/',
  });
  await navigator.serviceWorker.ready;
  return registration;
}

export async function getCurrentBrowserPushSubscription(): Promise<PushSubscription | null> {
  if (getBrowserPushSupportStatus() !== 'supported') {
    return null;
  }
  const registration = await navigator.serviceWorker.getRegistration('/');
  if (!registration) {
    return null;
  }
  return registration.pushManager.getSubscription();
}

export async function subscribeBrowserWebPush(): Promise<PushSubscription> {
  if (getBrowserPushSupportStatus() !== 'supported') {
    throw new Error('Browser ini tidak mendukung Web Push Notification.');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(
      permission === 'denied'
        ? 'Izin notifikasi browser ditolak. Aktifkan melalui pengaturan situs browser Anda.'
        : 'Izin notifikasi belum diberikan.'
    );
  }

  const keyRes = await fetch('/api/notifications/push/vapid-key', {
    credentials: 'include',
  });
  if (!keyRes.ok) {
    throw new Error('Gagal mengambil kunci VAPID server');
  }
  const keyJson = (await keyRes.json()) as { public_key?: string };
  if (!keyJson.public_key) {
    throw new Error('Kunci VAPID publik tidak tersedia');
  }

  const registration = await ensureNotificationServiceWorker();
  let sub = await registration.pushManager.getSubscription();
  if (!sub) {
    const applicationServerKey = urlBase64ToUint8Array(keyJson.public_key);
    sub = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: applicationServerKey.buffer as ArrayBuffer,
    });
  }

  const subJson = sub.toJSON();
  const p256dh = subJson.keys?.p256dh;
  const auth = subJson.keys?.auth;
  if (!sub.endpoint || !p256dh || !auth) {
    throw new Error('Subscription browser tidak lengkap');
  }

  const saveRes = await fetch('/api/notifications/push/subscribe', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      endpoint: sub.endpoint,
      keys: { p256dh, auth },
      user_agent: navigator.userAgent.slice(0, 280),
    }),
  });
  if (!saveRes.ok) {
    const errBody = (await saveRes.json().catch(() => null)) as {
      message?: string;
    } | null;
    throw new Error(errBody?.message ?? 'Gagal menyimpan subscription Web Push');
  }

  return sub;
}

export async function unsubscribeBrowserWebPush(): Promise<void> {
  const existing = await getCurrentBrowserPushSubscription();
  if (!existing) {
    return;
  }
  const endpoint = existing.endpoint;
  await existing.unsubscribe().catch(() => {});
  await fetch('/api/notifications/push/subscribe', {
    method: 'DELETE',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint }),
  });
}
