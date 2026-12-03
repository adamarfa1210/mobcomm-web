'use client';

import { useEffect, useRef } from 'react';
import {
  invalidateTopics,
  revalidateAllActiveQueries,
} from '@/lib/realtime-cache';
import type { RealtimeStatus } from './auth-provider';

interface PortalRealtimeSyncProps {
  userId: string;
  onStatusChange: (status: RealtimeStatus) => void;
  onRefreshAuth: (options?: { silent?: boolean }) => Promise<void>;
}

/**
 * Loaded lazily only for authenticated portal sessions so /login stays free of internal portal endpoint maps.
 */
export function PortalRealtimeSync({
  userId,
  onStatusChange,
  onRefreshAuth,
}: PortalRealtimeSyncProps) {
  const lastFocusSyncRef = useRef<number>(0);

  useEffect(() => {
    if (!userId || typeof EventSource === 'undefined') {
      onStatusChange('idle');
      return;
    }

    const eventSource = new EventSource('/api/events');

    eventSource.addEventListener('connected', () => {
      onStatusChange('live');
    });

    eventSource.addEventListener('open', () => {
      onStatusChange('live');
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
            void onRefreshAuth({ silent: true });
          }
        }
      } catch {
        // Ignore malformed SSE payload
      }
    });

    eventSource.onerror = () => {
      onStatusChange('reconnecting');
    };

    return () => {
      eventSource.close();
    };
  }, [userId, onRefreshAuth, onStatusChange]);

  useEffect(() => {
    if (!userId) return;

    function handleFocusRevalidate() {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastFocusSyncRef.current < 5000) return;
      lastFocusSyncRef.current = now;
      revalidateAllActiveQueries();
      void onRefreshAuth({ silent: true });
    }

    window.addEventListener('focus', handleFocusRevalidate);
    document.addEventListener('visibilitychange', handleFocusRevalidate);
    return () => {
      window.removeEventListener('focus', handleFocusRevalidate);
      document.removeEventListener('visibilitychange', handleFocusRevalidate);
    };
  }, [userId, onRefreshAuth]);

  return null;
}
