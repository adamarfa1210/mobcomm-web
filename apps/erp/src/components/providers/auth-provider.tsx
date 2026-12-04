'use client';

import dynamic from 'next/dynamic';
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

const PortalRealtimeSync = dynamic(
  () =>
    import('./portal-realtime-sync').then((m) => m.PortalRealtimeSync),
  { ssr: false }
);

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
  must_change_password?: boolean;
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
  password_change_only?: boolean;
  pending_reset_count?: number;
}

export type RealtimeStatus = 'idle' | 'live' | 'reconnecting';

export interface AuthContextValue {
  user: AuthUser | null;
  permissions: Record<string, string>;
  hiddenMenus: string[];
  onboardingRequired: boolean;
  passwordChangeOnly: boolean;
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
  passwordChangeOnly: false,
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
  const [passwordChangeOnly, setPasswordChangeOnly] = useState(
    Boolean(
      initialAuth?.password_change_only ??
        (initialAuth?.user?.profile_completed &&
          initialAuth?.user?.must_change_password)
    )
  );
  const [pendingResetCount, setPendingResetCount] = useState(
    initialAuth?.pending_reset_count ?? 0
  );
  const [loading, setLoading] = useState(!initialAuth && pathname !== '/login');
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>(
    initialAuth ? 'live' : 'idle'
  );

  const inflightAuthRef = useRef<Promise<void> | null>(null);

  const hydrateAuth = useCallback((payload: AuthBootstrapData) => {
    setUser(payload.user);
    setPermissions(payload.permissions ?? {});
    setHiddenMenus(payload.hidden_menus ?? []);
    setOnboardingRequired(Boolean(payload.onboarding_required));
    setPasswordChangeOnly(
      Boolean(
        payload.password_change_only ??
          (payload.user?.profile_completed && payload.user?.must_change_password)
      )
    );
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
            setPasswordChangeOnly(false);
            setPendingResetCount(0);
            setRealtimeStatus('idle');
            if (res.status === 401 && pathname !== '/login') {
              void import('@/lib/realtime-cache')
                .then((m) => m.clearRealtimeCache())
                .catch(() => null);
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
    [hydrateAuth, pathname]
  );

  useEffect(() => {
    if (!initialAuth && pathname !== '/login') {
      void refreshAuth({ silent: true });
    }
  }, [initialAuth, pathname, refreshAuth]);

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
    void import('@/lib/realtime-cache')
      .then((m) => m.clearRealtimeCache())
      .catch(() => null);
    setUser(null);
    setPermissions({});
    setHiddenMenus([]);
    setOnboardingRequired(false);
    setPasswordChangeOnly(false);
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
        passwordChangeOnly,
        pendingResetCount,
        loading,
        realtimeStatus,
        hydrateAuth,
        refreshAuth,
        logout,
      }}
    >
      {user?.id && !onboardingRequired ? (
        <PortalRealtimeSync
          userId={user.id}
          onStatusChange={setRealtimeStatus}
          onRefreshAuth={refreshAuth}
        />
      ) : null}
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
