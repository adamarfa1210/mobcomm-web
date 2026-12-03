'use client';

import { usePathname, useRouter } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  clearRealtimeCache,
  invalidateTopics,
  revalidateAllActiveQueries,
} from '@/lib/realtime-cache';

export interface AuthUser {
  id: string;
  nim: string;
  full_name: string | null;
  nickname: string | null;
  assistant_code: string | null;
  birth_date: string | null;
  avatar_url: string | null;
  prodi: string | null;
  angkatan: string | null;
  whatsapp_number: string | null;
  instagram: string | null;
  status: string;
  profile_completed: boolean;
  jabatan: {
    id: string;
    name: string;
  };
}

export interface AuthBootstrapData {
  user: AuthUser;
  permissions: Record<string, string>;
  hidden_menus: string[];
  onboarding_required: boolean;
  pending_reset_count?: number;
}

export type RealtimeStatus = 'idle' | 'live' | 'reconnecting';

export interface AuthContextValue {
  user: AuthUser | null;
  permissions: Record<string, string>;
  hiddenMenus: string[];
  onboardingRequired: boolean;
  pendingResetCount: number;
  loading: boolean;
  realtimeStatus: RealtimeStatus;
  hydrateAuth: (payload: AuthBootstrapData) => void;
  refreshAuth: (options?: { silent?: boolean }) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  permissions: {},
  hiddenMenus: [],
  onboardingRequired: false,
  pendingResetCount: 0,
  loading: true,
  realtimeStatus: 'idle',
  hydrateAuth: () => {},
  refreshAuth: async () => {},
  logout: async () => {},
});

export function AuthProvider({
  children,
  initialAuth = null,
}: {
  children: ReactNode;
  initialAuth?: AuthBootstrapData | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<AuthUser | null>(initialAuth?.user ?? null);
  const [permissions, setPermissions] = useState<Record<string, string>>(
    initialAuth?.permissions ?? {}
  );
  const [hiddenMenus, setHiddenMenus] = useState<string[]>(
    initialAuth?.hidden_menus ?? []
  );
  const [onboardingRequired, setOnboardingRequired] = useState(
    Boolean(initialAuth?.onboarding_required)
  );
  const [pendingResetCount, setPendingResetCount] = useState(
    initialAuth?.pending_reset_count ?? 0
  );
  const [loading, setLoading] = useState(!initialAuth && pathname !== '/login');
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>(
    initialAuth ? 'live' : 'idle'
  );

  const inflightAuthRef = useRef<Promise<void> | null>(null);
  const lastFocusSyncRef = useRef<number>(0);

  const hydrateAuth = useCallback((payload: AuthBootstrapData) => {
    setUser(payload.user);
    setPermissions(payload.permissions ?? {});
    setHiddenMenus(payload.hidden_menus ?? []);
    setOnboardingRequired(Boolean(payload.onboarding_required));
    if (typeof payload.pending_reset_count === 'number') {
      setPendingResetCount(payload.pending_reset_count);
    }
    setLoading(false);
  }, []);

  const refreshAuth = useCallback(
    async (options: { silent?: boolean } = {}) => {
      if (inflightAuthRef.current) {
        return inflightAuthRef.current;
      }

      const promise = (async () => {
        try {
          const res = await fetch('/api/auth/me', {
            credentials: 'include',
            cache: 'no-store',
          });
          if (!res.ok) {
            setUser(null);
            setPermissions({});
            setHiddenMenus([]);
            setOnboardingRequired(false);
            setPendingResetCount(0);
            setRealtimeStatus('idle');
            if (res.status === 401) {
              clearRealtimeCache();
            }
            return;
          }
          const data = (await res.json()) as AuthBootstrapData;
          hydrateAuth(data);
        } catch {
          if (!options.silent) {
            setUser(null);
          }
        } finally {
          setLoading(false);
          inflightAuthRef.current = null;
        }
      })();

      inflightAuthRef.current = promise;
      return promise;
    },
    [hydrateAuth]
  );

  useEffect(() => {
    if (!initialAuth && pathname !== '/login') {
      void refreshAuth({ silent: true });
    }
  }, [initialAuth, pathname, refreshAuth]);

  // Single SSE connection for live cross-user & cross-tab invalidation
  useEffect(() => {
    const userId = user?.id;
    if (!userId || typeof EventSource === 'undefined') {
      setRealtimeStatus('idle');
      return;
    }

    const eventSource = new EventSource('/api/events');

    eventSource.addEventListener('connected', () => {
      setRealtimeStatus('live');
    });

    eventSource.addEventListener('open', () => {
      setRealtimeStatus('live');
    });

    eventSource.addEventListener('invalidate', (event) => {
      try {
        const parsed = JSON.parse((event as MessageEvent<string>).data) as {
          topics?: string[];
        };
        const topics = Array.isArray(parsed.topics) ? parsed.topics : [];
        if (topics.length > 0) {
          invalidateTopics(topics, { broadcast: false });
          if (
            topics.includes('auth') ||
            topics.includes('reset-password') ||
            topics.includes('settings')
          ) {
            void refreshAuth({ silent: true });
          }
        }
      } catch {
        // Ignore malformed SSE payload
      }
    });

    eventSource.onerror = () => {
      setRealtimeStatus('reconnecting');
    };

    return () => {
      eventSource.close();
    };
  }, [user?.id, refreshAuth]);

  // Silent tab-focus revalidation (debounced >= 5s)
  useEffect(() => {
    if (!user?.id) return;

    function handleFocusRevalidate() {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastFocusSyncRef.current < 5000) return;
      lastFocusSyncRef.current = now;
      revalidateAllActiveQueries();
      void refreshAuth({ silent: true });
    }

    window.addEventListener('focus', handleFocusRevalidate);
    document.addEventListener('visibilitychange', handleFocusRevalidate);
    return () => {
      window.removeEventListener('focus', handleFocusRevalidate);
      document.removeEventListener('visibilitychange', handleFocusRevalidate);
    };
  }, [user?.id, refreshAuth]);

  useEffect(() => {
    if (loading) return;
    if (!user && pathname !== '/login' && pathname !== '/coming-soon') {
      router.replace('/login');
      return;
    }
    if (
      user &&
      onboardingRequired &&
      pathname !== '/lengkapi-akun' &&
      pathname !== '/login'
    ) {
      router.replace('/lengkapi-akun');
    }
  }, [loading, user, onboardingRequired, pathname, router]);

  const logout = useCallback(async () => {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
    }).catch(() => null);
    clearRealtimeCache();
    setUser(null);
    setPermissions({});
    setHiddenMenus([]);
    setOnboardingRequired(false);
    setPendingResetCount(0);
    setRealtimeStatus('idle');
    router.push('/login');
  }, [router]);

  return (
    <AuthContext.Provider
      value={{
        user,
        permissions,
        hiddenMenus,
        onboardingRequired,
        pendingResetCount,
        loading,
        realtimeStatus,
        hydrateAuth,
        refreshAuth,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
