import { describe, expect, it } from 'vitest';
import {
  isJabatanEventRelevantToPermissions,
  resolveEffectiveNotificationChannels,
} from '../../apps/api/src/services/notification.service.js';

describe('M17 — Notification 3-Layer Policy & Permission Resolver', () => {
  it('allows user preference to mute channels allowed by policy, never escalate above policy', () => {
    const catalog = { defaultInApp: true, defaultPush: true };

    // Policy allows both; user mutes push -> inApp true, push false
    const mutedPush = resolveEffectiveNotificationChannels({
      catalogItem: catalog,
      policy: { in_app_enabled: true, push_enabled: true },
      preference: { in_app_enabled: true, push_enabled: false },
    });
    expect(mutedPush).toEqual({
      inApp: true,
      push: false,
      policyInAppAllowed: true,
      policyPushAllowed: true,
    });

    // Policy disables push; even if user pref has push_enabled: true -> push remains false
    const policyBlockedPush = resolveEffectiveNotificationChannels({
      catalogItem: catalog,
      policy: { in_app_enabled: true, push_enabled: false },
      preference: { in_app_enabled: true, push_enabled: true },
    });
    expect(policyBlockedPush).toEqual({
      inApp: true,
      push: false,
      policyInAppAllowed: true,
      policyPushAllowed: false,
    });

    // forcePushOff overrides push (e.g., non-featured news)
    const nonFeatured = resolveEffectiveNotificationChannels({
      catalogItem: catalog,
      policy: { in_app_enabled: true, push_enabled: true },
      preference: null,
      forcePushOff: true,
    });
    expect(nonFeatured.inApp).toBe(true);
    expect(nonFeatured.push).toBe(false);
  });

  it('filters JABATAN events strictly by jabatan permissions', () => {
    const staffPerms = {
      'proker.manager': 'DENIED',
      'kas.asisten': 'HIDDEN',
      'reset_pw.acc': 'DENIED',
      'kalender.lab': 'VIEW_ONLY',
    };
    expect(
      isJabatanEventRelevantToPermissions('proker.lead_assigned', staffPerms)
    ).toBe(false);
    expect(
      isJabatanEventRelevantToPermissions('finance.request_created', staffPerms)
    ).toBe(false);
    expect(
      isJabatanEventRelevantToPermissions('reset_pw.request_created', staffPerms)
    ).toBe(false);
    expect(
      isJabatanEventRelevantToPermissions('calendar.event_changed', staffPerms)
    ).toBe(true);
    expect(
      isJabatanEventRelevantToPermissions('finance.request_approved', staffPerms)
    ).toBe(true);

    const bendaharaPerms = {
      'proker.manager': 'DENIED',
      'kas.asisten': 'CRUD',
      'reset_pw.acc': 'DENIED',
      'kalender.lab': 'HIDDEN',
    };
    expect(
      isJabatanEventRelevantToPermissions('finance.request_created', bendaharaPerms)
    ).toBe(true);
    expect(
      isJabatanEventRelevantToPermissions('calendar.event_reminder', bendaharaPerms)
    ).toBe(false);
  });
});
