'use client';

import { usePathname, useRouter } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

export interface AuthUser {
  id: string;
  nim: string;
  full_name: string | null;
  nickname: string | null;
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

export interface AuthContextValue {
  user: AuthUser | null;
  permissions: Record<string, string>;
  hiddenMenus: string[];
  onboardingRequired: boolean;
  pendingResetCount: number;
  loading: boolean;
  refreshAuth: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  permissions: {},
  hiddenMenus: [],
  onboardingRequired: false,
  pendingResetCount: 0,
  loading: true,
  refreshAuth: async () => {},
  logout: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [permissions, setPermissions] = useState<Record<string, string>>({});
  const [hiddenMenus, setHiddenMenus] = useState<string[]>([]);
  const [onboardingRequired, setOnboardingRequired] = useState(false);
  const [pendingResetCount, setPendingResetCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const refreshAuth = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me', {
        credentials: 'include',
      });
      if (!res.ok) {
        setUser(null);
        setPermissions({});
        setHiddenMenus([]);
        setOnboardingRequired(false);
        setPendingResetCount(0);
        return;
      }
      const data = (await res.json()) as {
        user: AuthUser;
        permissions: Record<string, string>;
        hidden_menus: string[];
        onboarding_required: boolean;
        pending_reset_count: number;
      };
      setUser(data.user);
      setPermissions(data.permissions ?? {});
      setHiddenMenus(data.hidden_menus ?? []);
      setOnboardingRequired(Boolean(data.onboarding_required));
      setPendingResetCount(data.pending_reset_count ?? 0);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  useEffect(() => {
    if (loading) return;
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
    setUser(null);
    setPermissions({});
    setHiddenMenus([]);
    setOnboardingRequired(false);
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
