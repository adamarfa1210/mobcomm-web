import { EventEmitter } from 'node:events';

export type RealtimeTopic =
  | 'auth'
  | 'dashboard'
  | 'assistants'
  | 'prokers'
  | 'finance'
  | 'calendar'
  | 'attendance'
  | 'draft'
  | 'news'
  | 'reset-password'
  | 'settings'
  | 'profile'
  | 'notifications';

export interface RealtimeEventPayload {
  topics: RealtimeTopic[];
  path: string;
  method: string;
  ts: number;
  targetAssistantIds?: string[];
}

const INVALIDATION_EVENT = 'invalidate';

// ponytail: Single-process EventEmitter bus; ceiling is one Node API instance (upgrade via PG LISTEN/NOTIFY or Redis pub/sub for horizontal scale).
export class RealtimeEventBus {
  private readonly emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(200);
  }

  publish(payload: RealtimeEventPayload): void {
    this.emitter.emit(INVALIDATION_EVENT, payload);
  }

  subscribe(listener: (payload: RealtimeEventPayload) => void): () => void {
    this.emitter.on(INVALIDATION_EVENT, listener);
    return () => {
      this.emitter.off(INVALIDATION_EVENT, listener);
    };
  }
}

export function resolveTopicsForPath(path: string): RealtimeTopic[] {
  if (path.startsWith('/api/finance')) {
    return ['finance', 'dashboard'];
  }
  if (path.startsWith('/api/prokers')) {
    return ['prokers', 'dashboard'];
  }
  if (path.startsWith('/api/assistants')) {
    return ['assistants', 'dashboard', 'auth'];
  }
  if (path.startsWith('/api/reset-password')) {
    return ['reset-password', 'auth', 'dashboard'];
  }
  if (
    path.startsWith('/api/auth/forgot-password') ||
    path.startsWith('/api/auth/complete-onboarding') ||
    path.startsWith('/api/auth/complete-password-reset')
  ) {
    return ['reset-password', 'auth', 'assistants', 'dashboard'];
  }
  if (path.startsWith('/api/calendar/categories')) {
    return ['calendar', 'settings', 'dashboard'];
  }
  if (path.startsWith('/api/calendar')) {
    return ['calendar', 'dashboard'];
  }
  if (path.startsWith('/api/attendance')) {
    return ['attendance', 'draft', 'calendar', 'settings'];
  }
  if (path.startsWith('/api/drafts')) {
    return ['draft', 'attendance'];
  }
  if (path.startsWith('/api/news')) {
    return ['news', 'dashboard'];
  }
  if (path.startsWith('/api/settings/mcp-tokens')) {
    return ['settings', 'profile', 'auth', 'assistants'];
  }
  if (path.startsWith('/api/settings/notifications')) {
    return ['settings', 'notifications'];
  }
  if (path.startsWith('/api/settings')) {
    return ['settings', 'auth', 'assistants', 'dashboard'];
  }
  if (path.startsWith('/api/profile/mcp-tokens')) {
    return ['profile', 'settings', 'auth', 'assistants'];
  }
  if (path.startsWith('/api/profile')) {
    return ['profile', 'auth', 'assistants'];
  }
  if (path.startsWith('/api/cms')) {
    return ['dashboard'];
  }
  return [];
}
