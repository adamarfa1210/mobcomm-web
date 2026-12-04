import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import type { ReactNode } from 'react';
import {
  AuthProvider,
  type AuthBootstrapData,
} from '@/components/providers/auth-provider';
import { fetchServerJson } from '@/lib/server-api';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'ERP Mobcomm — Mobile Communication Laboratory',
  description:
    'Portal ERP Internal Mobile Communication Laboratory Telkom University',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: '/assets/logo-mobcomm.png',
    shortcut: '/assets/logo-mobcomm.png',
    apple: '/assets/logo-mobcomm.png',
  },
};

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  const initialAuth = await fetchServerJson<AuthBootstrapData>('/api/auth/me');

  return (
    <html lang="id" className={inter.variable}>
      <body className="min-h-screen bg-[#F4F5F6] text-[#111827] antialiased">
        <AuthProvider initialAuth={initialAuth}>{children}</AuthProvider>
      </body>
    </html>
  );
}
