'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';

export interface CacheSnapshot<T> {
  data: T | undefined;
  error: string | null;
  isLoading: boolean;
  isValidating: boolean;
  updatedAt: number;
}

const EMPTY_SNAPSHOT: CacheSnapshot<unknown> = Object.freeze({
  data: undefined,
  error: null,
  isLoading: true,
  isValidating: false,
  updatedAt: 0,
});

const IDLE_SNAPSHOT: CacheSnapshot<unknown> = Object.freeze({
  data: undefined,
  error: null,
  isLoading: false,
  isValidating: false,
  updatedAt: 0,
});

const STORAGE_PREFIX = 'mobcomm_rt_v1:';
const STORAGE_MAX_BYTES = 120_000;
const BROADCAST_CHANNEL_NAME = 'mobcomm-realtime';

const cacheStore = new Map<string, CacheSnapshot<unknown>>();
const inflightRequests = new Map<string, Promise<unknown>>();
const keyListeners = new Map<string, Set<() => void>>();
const activeTopicUrls = new Map<string, Map<string, number>>();
const urlTopics = new Map<string, Set<string>>();
const lastIdleWarmupKey = { value: '' };

let broadcastChannel: BroadcastChannel | null = null;

function getBroadcastChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return null;
  }
  if (!broadcastChannel) {
    broadcastChannel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    broadcastChannel.onmessage = (event: MessageEvent<{ topics?: string[] }>) => {
      const topics = event.data?.topics;
      if (Array.isArray(topics) && topics.length > 0) {
        invalidateTopics(topics, { broadcast: false });
      }
    };
  }
  return broadcastChannel;
}

function notifyKey(url: string): void {
  const listeners = keyListeners.get(url);
  if (!listeners) return;
  for (const listener of listeners) {
    listener();
  }
}

function setSnapshot<T>(url: string, next: CacheSnapshot<T>): void {
  cacheStore.set(url, next as CacheSnapshot<unknown>);
  notifyKey(url);
}

function subscribeKey(url: string | null, listener: () => void): () => void {
  if (!url) {
    return () => {};
  }
  let set = keyListeners.get(url);
  if (!set) {
    set = new Set();
    keyListeners.set(url, set);
  }
  set.add(listener);
  return () => {
    const current = keyListeners.get(url);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) {
      keyListeners.delete(url);
    }
  };
}

function registerUrlTopics(url: string, topics: readonly string[]): () => void {
  for (const topic of topics) {
    let counts = activeTopicUrls.get(topic);
    if (!counts) {
      counts = new Map();
      activeTopicUrls.set(topic, counts);
    }
    counts.set(url, (counts.get(url) ?? 0) + 1);
  }
  let perUrl = urlTopics.get(url);
  if (!perUrl) {
    perUrl = new Set();
    urlTopics.set(url, perUrl);
  }
  for (const topic of topics) {
    perUrl.add(topic);
  }

  return () => {
    for (const topic of topics) {
      const counts = activeTopicUrls.get(topic);
      if (!counts) continue;
      const nextCount = (counts.get(url) ?? 0) - 1;
      if (nextCount <= 0) {
        counts.delete(url);
      } else {
        counts.set(url, nextCount);
      }
      if (counts.size === 0) {
        activeTopicUrls.delete(topic);
      }
    }
  };
}

function saveToSessionStorage<T>(url: string, data: T, updatedAt: number): void {
  if (typeof window === 'undefined') return;
  try {
    const encoded = JSON.stringify({ data, updatedAt });
    if (encoded.length <= STORAGE_MAX_BYTES) {
      window.sessionStorage.setItem(`${STORAGE_PREFIX}${url}`, encoded);
    }
  } catch {
    // Ignore storage quota or private-mode restriction
  }
}

function readFromSessionStorage<T>(
  url: string
): { data: T; updatedAt: number } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(`${STORAGE_PREFIX}${url}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { data?: T; updatedAt?: number };
    if (parsed.data === undefined) return null;
    return {
      data: parsed.data,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
    };
  } catch {
    return null;
  }
}

export function clearRealtimeCache(): void {
  const keys = Array.from(cacheStore.keys());
  cacheStore.clear();
  inflightRequests.clear();
  lastIdleWarmupKey.value = '';
  for (const key of keys) {
    notifyKey(key);
  }
  if (typeof window !== 'undefined') {
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < window.sessionStorage.length; i++) {
        const key = window.sessionStorage.key(i);
        if (key?.startsWith(STORAGE_PREFIX)) {
          toRemove.push(key);
        }
      }
      for (const key of toRemove) {
        window.sessionStorage.removeItem(key);
      }
    } catch {
      // Ignore storage access errors
    }
  }
}

export function seedCache<T>(url: string, data: T): void {
  const now = Date.now();
  setSnapshot<T>(url, {
    data,
    error: null,
    isLoading: false,
    isValidating: false,
    updatedAt: now,
  });
  saveToSessionStorage(url, data, now);
}

async function fetchAndStore<T>(
  url: string,
  options: { background?: boolean } = {}
): Promise<T | undefined> {
  const existingInflight = inflightRequests.get(url);
  if (existingInflight) {
    return (await existingInflight) as T | undefined;
  }

  const current = cacheStore.get(url) as CacheSnapshot<T> | undefined;
  const hasData = current?.data !== undefined;
  if (!options.background || hasData) {
    setSnapshot<T>(url, {
      data: current?.data,
      error: null,
      isLoading: !hasData,
      isValidating: true,
      updatedAt: current?.updatedAt ?? 0,
    });
  }

  const promise = (async (): Promise<T | undefined> => {
    try {
      const res = await fetch(url, {
        credentials: 'include',
        cache: 'no-store',
      });
      if (res.status === 401) {
        clearRealtimeCache();
        return undefined;
      }
      if (!res.ok) {
        const errPayload = (await res.json().catch(() => null)) as {
          message?: string;
        } | null;
        const latest = cacheStore.get(url) as CacheSnapshot<T> | undefined;
        setSnapshot<T>(url, {
          data: latest?.data,
          error: errPayload?.message ?? `Gagal memuat data (${res.status})`,
          isLoading: false,
          isValidating: false,
          updatedAt: latest?.updatedAt ?? 0,
        });
        return latest?.data;
      }

      const json = (await res.json()) as T;
      const now = Date.now();
      setSnapshot<T>(url, {
        data: json,
        error: null,
        isLoading: false,
        isValidating: false,
        updatedAt: now,
      });
      saveToSessionStorage(url, json, now);
      return json;
    } catch {
      const latest = cacheStore.get(url) as CacheSnapshot<T> | undefined;
      setSnapshot<T>(url, {
        data: latest?.data,
        error: 'Tidak dapat terhubung ke server API.',
        isLoading: false,
        isValidating: false,
        updatedAt: latest?.updatedAt ?? 0,
      });
      return latest?.data;
    } finally {
      inflightRequests.delete(url);
    }
  })();

  inflightRequests.set(url, promise);
  return await promise;
}

export async function prefetchUrl<T = unknown>(
  url: string,
  options: { staleTimeMs?: number } = {}
): Promise<T | undefined> {
  const staleTimeMs = options.staleTimeMs ?? 5000;
  const existing = cacheStore.get(url) as CacheSnapshot<T> | undefined;
  if (
    existing?.data !== undefined &&
    Date.now() - existing.updatedAt < staleTimeMs
  ) {
    return existing.data;
  }
  return await fetchAndStore<T>(url, { background: true });
}

export async function revalidateUrl<T = unknown>(
  url: string
): Promise<T | undefined> {
  return await fetchAndStore<T>(url, { background: false });
}

function urlMatchesTopics(url: string, topicSet: Set<string>): boolean {
  const registered = urlTopics.get(url);
  if (registered) {
    for (const topic of registered) {
      if (topicSet.has(topic)) return true;
    }
  }
  if (topicSet.has('dashboard') && url.startsWith('/api/dashboard')) return true;
  if (topicSet.has('assistants') && url.startsWith('/api/assistants'))
    return true;
  if (topicSet.has('prokers') && url.startsWith('/api/prokers')) return true;
  if (topicSet.has('finance') && url.startsWith('/api/finance')) return true;
  if (topicSet.has('calendar') && url.startsWith('/api/calendar')) return true;
  if (topicSet.has('news') && url.startsWith('/api/news')) return true;
  if (topicSet.has('reset-password') && url.startsWith('/api/reset-password'))
    return true;
  if (
    topicSet.has('settings') &&
    (url.startsWith('/api/settings') || url.startsWith('/api/calendar/config'))
  ) {
    return true;
  }
  return false;
}

export function invalidateTopics(
  topics: readonly string[],
  options: { broadcast?: boolean } = {}
): void {
  if (topics.length === 0) return;

  if (options.broadcast !== false) {
    getBroadcastChannel()?.postMessage({ topics });
  }

  const topicSet = new Set(topics);
  const activeUrlsToRefresh = new Set<string>();
  for (const topic of topicSet) {
    const counts = activeTopicUrls.get(topic);
    if (!counts) continue;
    for (const url of counts.keys()) {
      activeUrlsToRefresh.add(url);
    }
  }

  for (const [cachedUrl, snap] of cacheStore.entries()) {
    if (!activeUrlsToRefresh.has(cachedUrl) && urlMatchesTopics(cachedUrl, topicSet)) {
      cacheStore.set(cachedUrl, {
        ...snap,
        updatedAt: 0,
      });
    }
  }

  for (const url of activeUrlsToRefresh) {
    void revalidateUrl(url);
  }
}

export function revalidateAllActiveQueries(): void {
  const urls = new Set<string>();
  for (const counts of activeTopicUrls.values()) {
    for (const url of counts.keys()) {
      urls.add(url);
    }
  }
  for (const url of urls) {
    void revalidateUrl(url);
  }
}

export const ROUTE_PREFETCH_MAP: Record<string, readonly string[]> = {
  '/': ['/api/dashboard?range=MONTH'],
  '/asisten': [
    '/api/assistants',
    '/api/settings/jabatan',
    '/api/settings/divisions',
  ],
  '/proker': ['/api/prokers', '/api/assistants'],
  '/keuangan': ['/api/finance/summary', '/api/finance/transactions'],
  '/keuangan/pengajuan': ['/api/finance/requests'],
  '/kalender': ['/api/calendar'],
  '/berita': ['/api/news?filter=ALL'],
  '/berita/kelola': ['/api/news?filter=ALL'],
  '/reset-password': ['/api/reset-password?status=ALL'],
  '/settings': ['/api/settings/rbac', '/api/calendar/config'],
};

export function prefetchRouteData(href: string): void {
  const cleanHref = href.split('?')[0] ?? href;
  const mapped = ROUTE_PREFETCH_MAP[cleanHref];
  if (mapped) {
    for (const apiUrl of mapped) {
      void prefetchUrl(apiUrl, { staleTimeMs: 4000 });
    }
    return;
  }

  const prokerMatch = /^\/proker\/([^/]+)(\/.*)?$/.exec(cleanHref);
  if (prokerMatch && prokerMatch[1]) {
    const prokerId = prokerMatch[1];
    void prefetchUrl(`/api/prokers/${prokerId}`, { staleTimeMs: 4000 });
    if (prokerMatch[2]?.startsWith('/panitia')) {
      void prefetchUrl('/api/assistants', { staleTimeMs: 4000 });
    }
  }
}

export function scheduleIdleWarmup(
  userKey: string,
  allowedHrefs: readonly string[]
): () => void {
  if (typeof window === 'undefined' || lastIdleWarmupKey.value === userKey) {
    return () => {};
  }
  lastIdleWarmupKey.value = userKey;

  const runWarmup = () => {
    for (const href of allowedHrefs) {
      prefetchRouteData(href);
    }
  };

  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(runWarmup, { timeout: 1200 });
    return () => window.cancelIdleCallback(id);
  }

  const timer = window.setTimeout(runWarmup, 450);
  return () => window.clearTimeout(timer);
}

export interface UseRealtimeQueryOptions<T> {
  topics?: readonly string[];
  initialData?: T | null;
  keepPreviousData?: boolean;
  staleTimeMs?: number;
}

export interface UseRealtimeQueryResult<T> {
  data: T | undefined;
  error: string | null;
  isLoading: boolean;
  isValidating: boolean;
  refresh: () => Promise<T | undefined>;
  mutate: (updater: T | ((prev: T | undefined) => T)) => void;
}

export function useRealtimeQuery<T>(
  url: string | null,
  options: UseRealtimeQueryOptions<T> = {}
): UseRealtimeQueryResult<T> {
  const {
    topics = [],
    initialData,
    keepPreviousData = false,
    staleTimeMs = 5000,
  } = options;
  const topicsKey = topics.join('|');

  const initialSnapshot = useMemo<CacheSnapshot<T> | undefined>(() => {
    if (initialData === undefined || initialData === null) {
      return undefined;
    }
    return {
      data: initialData,
      error: null,
      isLoading: false,
      isValidating: false,
      updatedAt: 1,
    };
  }, [initialData]);

  const subscribe = useCallback(
    (onStoreChange: () => void) => subscribeKey(url, onStoreChange),
    [url]
  );

  const getSnapshot = useCallback((): CacheSnapshot<T> => {
    if (!url) {
      return IDLE_SNAPSHOT as CacheSnapshot<T>;
    }
    const existing = cacheStore.get(url) as CacheSnapshot<T> | undefined;
    if (existing) {
      return existing;
    }
    return (initialSnapshot ?? EMPTY_SNAPSHOT) as CacheSnapshot<T>;
  }, [url, initialSnapshot]);

  const getServerSnapshot = useCallback((): CacheSnapshot<T> => {
    if (!url) {
      return IDLE_SNAPSHOT as CacheSnapshot<T>;
    }
    return (initialSnapshot ?? EMPTY_SNAPSHOT) as CacheSnapshot<T>;
  }, [url, initialSnapshot]);

  const snapshot = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot
  );

  const [previousData, setPreviousData] = useState<T | undefined>(
    initialData ?? undefined
  );

  useEffect(() => {
    if (snapshot.data !== undefined) {
      setPreviousData(snapshot.data);
    }
  }, [snapshot.data]);

  useEffect(() => {
    if (!url) return;

    getBroadcastChannel();

    const cleanupTopics = registerUrlTopics(
      url,
      topicsKey ? topicsKey.split('|') : []
    );

    const existing = cacheStore.get(url) as CacheSnapshot<T> | undefined;
    if (!existing) {
      if (initialData !== undefined && initialData !== null) {
        seedCache(url, initialData);
      } else {
        const restored = readFromSessionStorage<T>(url);
        if (restored) {
          setSnapshot<T>(url, {
            data: restored.data,
            error: null,
            isLoading: false,
            isValidating: true,
            updatedAt: restored.updatedAt,
          });
        }
      }
    }

    const afterSeed = cacheStore.get(url) as CacheSnapshot<T> | undefined;
    const isFresh =
      afterSeed?.data !== undefined &&
      Date.now() - afterSeed.updatedAt < staleTimeMs;

    if (!isFresh) {
      void prefetchUrl<T>(url, { staleTimeMs });
    }

    return () => {
      cleanupTopics();
    };
  }, [url, topicsKey, initialData, staleTimeMs]);

  const refresh = useCallback(async () => {
    if (!url) return undefined;
    return await revalidateUrl<T>(url);
  }, [url]);

  const mutate = useCallback(
    (updater: T | ((prev: T | undefined) => T)) => {
      if (!url) return;
      const current = cacheStore.get(url) as CacheSnapshot<T> | undefined;
      const nextData =
        typeof updater === 'function'
          ? (updater as (prev: T | undefined) => T)(current?.data)
          : updater;
      seedCache(url, nextData);
    },
    [url]
  );

  const effectiveData =
    snapshot.data !== undefined
      ? snapshot.data
      : keepPreviousData
        ? previousData
        : undefined;

  return {
    data: effectiveData,
    error: snapshot.error,
    isLoading:
      effectiveData === undefined && snapshot.isLoading,
    isValidating: snapshot.isValidating,
    refresh,
    mutate,
  };
}
