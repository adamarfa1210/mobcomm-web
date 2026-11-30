import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { AppShell } from '@/components/layout/app-shell';
import type { AuthBootstrapData } from '@/components/providers/auth-provider';
import { fetchServerJson } from '@/lib/server-api';

export default async function PortalLayout({
  children,
}: {
  children: ReactNode;
}) {
  const initialAuth = await fetchServerJson<AuthBootstrapData>('/api/auth/me');

  if (!initialAuth?.user) {
    redirect('/login');
  }

  if (initialAuth.onboarding_required) {
    redirect('/lengkapi-akun');
  }

  return <AppShell>{children}</AppShell>;
}
