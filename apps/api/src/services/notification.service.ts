import {
  NOTIFICATION_EVENT_CATALOG,
  type NotificationEventCatalogItem,
  type NotificationEventKey,
  type NotificationPreferenceItemDto,
  type ProkerRole,
} from '@mobcomm/shared';
import { and, eq, inArray, or } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import {
  assistants,
  jabatanPermissions,
  notificationRolePolicies,
  notifications,
  notificationUserPreferences,
  prokerDivisions,
  prokerMembers,
  prokerRolePermissions,
  prokers,
} from '../db/schema.js';
import {
  mapDisplayRoleToProkerRoleKey,
  resolveProkerMemberAccess,
} from '../lib/proker-access.js';
import type { RealtimeEventBus } from './realtime.service.js';
import type { WebPushService } from './web-push.service.js';

export interface NotificationChannelResolution {
  inApp: boolean;
  push: boolean;
  policyInAppAllowed: boolean;
  policyPushAllowed: boolean;
}

export function resolveEffectiveNotificationChannels(params: {
  catalogItem: Pick<NotificationEventCatalogItem, 'defaultInApp' | 'defaultPush'>;
  policy?: { in_app_enabled: boolean; push_enabled: boolean } | null;
  preference?: { in_app_enabled: boolean; push_enabled: boolean } | null;
  forcePushOff?: boolean;
}): NotificationChannelResolution {
  const policyInAppAllowed =
    params.policy?.in_app_enabled ?? params.catalogItem.defaultInApp;
  const policyPushAllowed =
    params.policy?.push_enabled ?? params.catalogItem.defaultPush;

  const userInApp = params.preference?.in_app_enabled ?? true;
  const userPush = params.preference?.push_enabled ?? true;

  return {
    inApp: policyInAppAllowed && userInApp,
    push: !params.forcePushOff && policyPushAllowed && userPush,
    policyInAppAllowed,
    policyPushAllowed,
  };
}

export interface NotificationTargetCandidate {
  assistantId: string;
  jabatanId: string;
  prokerRole?: ProkerRole | null;
}

export interface DispatchNotificationInput {
  eventKey: NotificationEventKey;
  title: string;
  body: string;
  actionUrl?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
  dedupeKeyPrefix?: string | null;
  actorAssistantId?: string | null;
  allowSelf?: boolean;
  forcePushOff?: boolean;
  targets: readonly NotificationTargetCandidate[];
}

const CATALOG_BY_KEY = new Map<NotificationEventKey, NotificationEventCatalogItem>(
  NOTIFICATION_EVENT_CATALOG.map((item) => [item.key, item])
);

export function isJabatanEventRelevantToPermissions(
  eventKey: NotificationEventKey,
  permissions: Record<string, string>
): boolean {
  switch (eventKey) {
    case 'proker.lead_assigned':
      return permissions['proker.manager'] === 'ALLOWED';
    case 'finance.request_created':
      return permissions['kas.asisten'] === 'CRUD';
    case 'reset_pw.request_created':
      return permissions['reset_pw.acc'] === 'ALLOWED';
    case 'calendar.event_changed':
    case 'calendar.event_reminder':
      return permissions['kalender.lab'] !== 'HIDDEN';
    default:
      return true;
  }
}

export class NotificationService {
  constructor(
    private readonly db: AppDatabase,
    private readonly realtimeBus?: RealtimeEventBus,
    private readonly webPushService?: WebPushService
  ) {}

  async dispatchToTargets(
    input: DispatchNotificationInput
  ): Promise<{ createdAssistantIds: string[]; pushedAssistantIds: string[] }> {
    const catalogItem = CATALOG_BY_KEY.get(input.eventKey);
    if (!catalogItem) {
      return { createdAssistantIds: [], pushedAssistantIds: [] };
    }

    // Deduplicate candidates by assistantId and exclude actor unless allowSelf
    const uniqueTargets = new Map<string, NotificationTargetCandidate>();
    for (const target of input.targets) {
      if (!input.allowSelf && input.actorAssistantId === target.assistantId) {
        continue;
      }
      if (!uniqueTargets.has(target.assistantId)) {
        uniqueTargets.set(target.assistantId, target);
      }
    }

    if (uniqueTargets.size === 0) {
      return { createdAssistantIds: [], pushedAssistantIds: [] };
    }

    const candidateList = Array.from(uniqueTargets.values());
    const candidateIds = candidateList.map((t) => t.assistantId);

    // Ensure targets are active and completed onboarding
    const activeRows = await this.db
      .select({
        id: assistants.id,
        jabatan_id: assistants.jabatan_id,
      })
      .from(assistants)
      .where(
        and(
          inArray(assistants.id, candidateIds),
          eq(assistants.status, 'Aktif'),
          eq(assistants.profile_completed, true)
        )
      );

    const activeMap = new Map(activeRows.map((row) => [row.id, row.jabatan_id]));
    const activeCandidates = candidateList.filter((c) => activeMap.has(c.assistantId));
    if (activeCandidates.length === 0) {
      return { createdAssistantIds: [], pushedAssistantIds: [] };
    }

    const scopeKeys = Array.from(
      new Set(
        activeCandidates
          .map((c) =>
            catalogItem.scopeType === 'PROKER_ROLE'
              ? c.prokerRole ?? null
              : activeMap.get(c.assistantId) ?? c.jabatanId
          )
          .filter((v): v is string => Boolean(v))
      )
    );

    const policyRows =
      scopeKeys.length > 0
        ? await this.db
            .select()
            .from(notificationRolePolicies)
            .where(
              and(
                eq(notificationRolePolicies.scope_type, catalogItem.scopeType),
                inArray(notificationRolePolicies.scope_key, scopeKeys),
                eq(notificationRolePolicies.event_key, input.eventKey)
              )
            )
        : [];
    const policyMap = new Map(policyRows.map((row) => [row.scope_key, row]));

    const prefRows = await this.db
      .select()
      .from(notificationUserPreferences)
      .where(
        and(
          inArray(
            notificationUserPreferences.assistant_id,
            activeCandidates.map((c) => c.assistantId)
          ),
          eq(notificationUserPreferences.event_key, input.eventKey)
        )
      );
    const prefMap = new Map(prefRows.map((row) => [row.assistant_id, row]));

    const inAppInserts: Array<typeof notifications.$inferInsert> = [];
    const pushTargetMap = new Map<string, boolean>();

    for (const candidate of activeCandidates) {
      const scopeKey =
        catalogItem.scopeType === 'PROKER_ROLE'
          ? candidate.prokerRole ?? null
          : activeMap.get(candidate.assistantId) ?? candidate.jabatanId;
      if (catalogItem.scopeType === 'PROKER_ROLE' && !scopeKey) {
        continue;
      }

      const resolution = resolveEffectiveNotificationChannels({
        catalogItem,
        policy: scopeKey ? policyMap.get(scopeKey) ?? null : null,
        preference: prefMap.get(candidate.assistantId) ?? null,
        forcePushOff: input.forcePushOff,
      });

      if (resolution.inApp) {
        const dedupeKey = input.dedupeKeyPrefix
          ? `${input.dedupeKeyPrefix}:${candidate.assistantId}`
          : null;
        inAppInserts.push({
          assistant_id: candidate.assistantId,
          event_key: input.eventKey,
          module: catalogItem.module,
          title: input.title,
          body: input.body,
          action_url: input.actionUrl ?? null,
          entity_type: input.entityType ?? null,
          entity_id: input.entityId ?? null,
          metadata: input.metadata ?? {},
          dedupe_key: dedupeKey,
          is_read: false,
        });
        pushTargetMap.set(candidate.assistantId, resolution.push);
      } else if (resolution.push) {
        // Even if in-app is muted, honor web push if explicitly enabled and no dedupe lock needed
        pushTargetMap.set(candidate.assistantId, true);
      }
    }

    let createdAssistantIds: string[] = [];
    if (inAppInserts.length > 0) {
      const inserted = input.dedupeKeyPrefix
        ? await this.db
            .insert(notifications)
            .values(inAppInserts)
            .onConflictDoNothing({ target: notifications.dedupe_key })
            .returning({ assistant_id: notifications.assistant_id })
        : await this.db
            .insert(notifications)
            .values(inAppInserts)
            .returning({ assistant_id: notifications.assistant_id });
      createdAssistantIds = inserted.map((r) => r.assistant_id);
    }

    if (createdAssistantIds.length > 0 && this.realtimeBus) {
      this.realtimeBus.publish({
        topics: ['notifications'],
        path: '/api/notifications',
        method: 'POST',
        ts: Date.now(),
        targetAssistantIds: createdAssistantIds,
      });
    }

    const pushedAssistantIds = Array.from(pushTargetMap.entries())
      .filter(([assistantId, shouldPush]) => {
        if (!shouldPush) return false;
        if (input.dedupeKeyPrefix && inAppInserts.length > 0) {
          return createdAssistantIds.includes(assistantId);
        }
        return true;
      })
      .map(([assistantId]) => assistantId);

    if (pushedAssistantIds.length > 0 && this.webPushService) {
      void this.webPushService
        .sendToAssistants(pushedAssistantIds, {
          title: input.title,
          body: input.body,
          url: input.actionUrl ?? '/',
          eventKey: input.eventKey,
          tag: input.entityId
            ? `${input.eventKey}:${input.entityId}`
            : input.eventKey,
        })
        .catch((err) => {
          console.error('[WebPush Dispatch Error]', err);
        });
    }

    return { createdAssistantIds, pushedAssistantIds };
  }

  async dispatchByJabatanRule(params: {
    eventKey: NotificationEventKey;
    ruleKey: string;
    allowedLevels: readonly string[];
    title: string;
    body: string;
    actionUrl?: string | null;
    entityType?: string | null;
    entityId?: string | null;
    metadata?: Record<string, unknown>;
    dedupeKeyPrefix?: string | null;
    actorAssistantId?: string | null;
    forcePushOff?: boolean;
  }): Promise<{ createdAssistantIds: string[]; pushedAssistantIds: string[] }> {
    const rows = await this.db
      .select({
        assistantId: assistants.id,
        jabatanId: assistants.jabatan_id,
      })
      .from(assistants)
      .innerJoin(
        jabatanPermissions,
        eq(assistants.jabatan_id, jabatanPermissions.jabatan_id)
      )
      .where(
        and(
          eq(assistants.status, 'Aktif'),
          eq(assistants.profile_completed, true),
          eq(jabatanPermissions.rule_key, params.ruleKey),
          inArray(jabatanPermissions.access_level, [...params.allowedLevels])
        )
      );

    return this.dispatchToTargets({
      eventKey: params.eventKey,
      title: params.title,
      body: params.body,
      actionUrl: params.actionUrl,
      entityType: params.entityType,
      entityId: params.entityId,
      metadata: params.metadata,
      dedupeKeyPrefix: params.dedupeKeyPrefix,
      actorAssistantId: params.actorAssistantId,
      forcePushOff: params.forcePushOff,
      targets: rows,
    });
  }

  async dispatchToAllActiveAssistants(params: {
    eventKey: NotificationEventKey;
    excludeHiddenRuleKey?: string;
    title: string;
    body: string;
    actionUrl?: string | null;
    entityType?: string | null;
    entityId?: string | null;
    metadata?: Record<string, unknown>;
    dedupeKeyPrefix?: string | null;
    actorAssistantId?: string | null;
    forcePushOff?: boolean;
  }): Promise<{ createdAssistantIds: string[]; pushedAssistantIds: string[] }> {
    const activeRows = await this.db
      .select({
        assistantId: assistants.id,
        jabatanId: assistants.jabatan_id,
      })
      .from(assistants)
      .where(
        and(
          eq(assistants.status, 'Aktif'),
          eq(assistants.profile_completed, true)
        )
      );

    let filtered = activeRows;
    if (params.excludeHiddenRuleKey) {
      const hiddenJabatans = await this.db
        .select({ jabatanId: jabatanPermissions.jabatan_id })
        .from(jabatanPermissions)
        .where(
          and(
            eq(jabatanPermissions.rule_key, params.excludeHiddenRuleKey),
            inArray(jabatanPermissions.access_level, ['HIDDEN', 'DENIED'])
          )
        );
      const hiddenSet = new Set(hiddenJabatans.map((r) => r.jabatanId));
      filtered = activeRows.filter((row) => !hiddenSet.has(row.jabatanId));
    }

    return this.dispatchToTargets({
      eventKey: params.eventKey,
      title: params.title,
      body: params.body,
      actionUrl: params.actionUrl,
      entityType: params.entityType,
      entityId: params.entityId,
      metadata: params.metadata,
      dedupeKeyPrefix: params.dedupeKeyPrefix,
      actorAssistantId: params.actorAssistantId,
      forcePushOff: params.forcePushOff,
      targets: filtered,
    });
  }

  async dispatchToAssistantIds(params: {
    eventKey: NotificationEventKey;
    assistantIds: readonly string[];
    title: string;
    body: string;
    actionUrl?: string | null;
    entityType?: string | null;
    entityId?: string | null;
    metadata?: Record<string, unknown>;
    dedupeKeyPrefix?: string | null;
    actorAssistantId?: string | null;
    allowSelf?: boolean;
    forcePushOff?: boolean;
  }): Promise<{ createdAssistantIds: string[]; pushedAssistantIds: string[] }> {
    if (params.assistantIds.length === 0) {
      return { createdAssistantIds: [], pushedAssistantIds: [] };
    }
    const rows = await this.db
      .select({
        assistantId: assistants.id,
        jabatanId: assistants.jabatan_id,
      })
      .from(assistants)
      .where(
        and(
          inArray(assistants.id, [...params.assistantIds]),
          eq(assistants.status, 'Aktif'),
          eq(assistants.profile_completed, true)
        )
      );

    return this.dispatchToTargets({
      eventKey: params.eventKey,
      title: params.title,
      body: params.body,
      actionUrl: params.actionUrl,
      entityType: params.entityType,
      entityId: params.entityId,
      metadata: params.metadata,
      dedupeKeyPrefix: params.dedupeKeyPrefix,
      actorAssistantId: params.actorAssistantId,
      allowSelf: params.allowSelf,
      forcePushOff: params.forcePushOff,
      targets: rows,
    });
  }

  async dispatchForProker(params: {
    eventKey: NotificationEventKey;
    prokerId: string;
    title: string;
    body: string;
    actionUrl?: string | null;
    entityType?: string | null;
    entityId?: string | null;
    metadata?: Record<string, unknown>;
    dedupeKeyPrefix?: string | null;
    actorAssistantId?: string | null;
    targetAssistantIdsOnly?: readonly string[];
    targetDivisionId?: string | null;
    isAllDivisions?: boolean;
    requireApproveProgressPermission?: boolean;
    requireKanbanVisible?: boolean;
  }): Promise<{ createdAssistantIds: string[]; pushedAssistantIds: string[] }> {
    const [proker] = await this.db
      .select()
      .from(prokers)
      .where(eq(prokers.id, params.prokerId));
    if (!proker) {
      return { createdAssistantIds: [], pushedAssistantIds: [] };
    }

    const [members, divisions, preloadedRolePerms] = await Promise.all([
      this.db
        .select({
          assistantId: prokerMembers.assistant_id,
          prokerRole: prokerMembers.proker_role,
          prokerDivisionId: prokerMembers.proker_division_id,
          jabatanId: assistants.jabatan_id,
        })
        .from(prokerMembers)
        .innerJoin(assistants, eq(prokerMembers.assistant_id, assistants.id))
        .where(
          and(
            eq(prokerMembers.proker_id, params.prokerId),
            eq(assistants.status, 'Aktif'),
            eq(assistants.profile_completed, true)
          )
        ),
      this.db
        .select({ id: prokerDivisions.id })
        .from(prokerDivisions)
        .where(eq(prokerDivisions.proker_id, params.prokerId)),
      this.db.select().from(prokerRolePermissions),
    ]);

    // Ensure lead_assistant_id is included as PENANGGUNG_JAWAB if not already in prokerMembers
    const memberByAssistant = new Map<
      string,
      {
        assistantId: string;
        prokerRole: ProkerRole | null;
        prokerDivisionId: string | null;
        jabatanId: string;
      }
    >();
    for (const m of members) {
      memberByAssistant.set(m.assistantId, {
        assistantId: m.assistantId,
        prokerRole: mapDisplayRoleToProkerRoleKey(m.prokerRole),
        prokerDivisionId: m.prokerDivisionId,
        jabatanId: m.jabatanId,
      });
    }

    if (!memberByAssistant.has(proker.lead_assistant_id)) {
      const [lead] = await this.db
        .select({ id: assistants.id, jabatan_id: assistants.jabatan_id })
        .from(assistants)
        .where(
          and(
            eq(assistants.id, proker.lead_assistant_id),
            eq(assistants.status, 'Aktif'),
            eq(assistants.profile_completed, true)
          )
        );
      if (lead) {
        memberByAssistant.set(lead.id, {
          assistantId: lead.id,
          prokerRole: 'PENANGGUNG_JAWAB',
          prokerDivisionId: null,
          jabatanId: lead.jabatan_id,
        });
      }
    }

    let candidates = Array.from(memberByAssistant.values());
    if (params.targetAssistantIdsOnly) {
      const onlySet = new Set(params.targetAssistantIdsOnly);
      candidates = candidates.filter((c) => onlySet.has(c.assistantId));
    }

    const targets: NotificationTargetCandidate[] = [];
    for (const candidate of candidates) {
      const resolvedRole: ProkerRole | null =
        candidate.assistantId === proker.lead_assistant_id
          ? 'PENANGGUNG_JAWAB'
          : candidate.prokerRole ??
            (params.eventKey === 'proker.member_assigned' ? 'STAFF_DIVISI' : null);
      if (!resolvedRole) {
        continue;
      }

      if (
        params.requireKanbanVisible ||
        params.requireApproveProgressPermission ||
        params.targetDivisionId ||
        params.isAllDivisions
      ) {
        const access = await resolveProkerMemberAccess({
          db: this.db,
          prokerId: params.prokerId,
          leadAssistantId: proker.lead_assistant_id,
          assistantId: candidate.assistantId,
          jabatanPermissions: {},
          divisions,
          preloadedRolePerms,
        });

        if (params.requireKanbanVisible && !access.canViewKanban) {
          continue;
        }

        if (params.requireApproveProgressPermission) {
          if (params.isAllDivisions) {
            if (!access.canManageAllDivisionsTask) {
              continue;
            }
          } else {
            const canApproveAll = access.kanbanAccess === 'CREATE_AND_APPROVE';
            const canApproveOwn =
              access.kanbanAccess === 'MANAGE_DIVISION_TASKS' &&
              Boolean(params.targetDivisionId) &&
              candidate.prokerDivisionId === params.targetDivisionId;
            if (!canApproveAll && !canApproveOwn) {
              continue;
            }
          }
        } else if (!params.isAllDivisions && params.targetDivisionId) {
          const canSeeDivision =
            access.canViewAllDivisionsKanban ||
            candidate.prokerDivisionId === params.targetDivisionId;
          if (!canSeeDivision) {
            continue;
          }
        }
      }

      targets.push({
        assistantId: candidate.assistantId,
        jabatanId: candidate.jabatanId,
        prokerRole: resolvedRole,
      });
    }

    return this.dispatchToTargets({
      eventKey: params.eventKey,
      title: params.title,
      body: params.body,
      actionUrl: params.actionUrl,
      entityType: params.entityType,
      entityId: params.entityId,
      metadata: params.metadata,
      dedupeKeyPrefix: params.dedupeKeyPrefix,
      actorAssistantId: params.actorAssistantId,
      targets,
    });
  }

  async getUserRelevantPreferences(params: {
    assistantId: string;
    jabatanId: string;
    permissions: Record<string, string>;
  }): Promise<{
    canManageSelf: boolean;
    prokerRoles: ProkerRole[];
    items: NotificationPreferenceItemDto[];
  }> {
    const canManageSelf = params.permissions['notifikasi.manage_self'] === 'ALLOWED';

    // Determine distinct ProkerRole(s) held by this assistant
    const [memberRows, leadRows] = await Promise.all([
      this.db
        .select({ prokerRole: prokerMembers.proker_role })
        .from(prokerMembers)
        .where(eq(prokerMembers.assistant_id, params.assistantId)),
      this.db
        .select({ id: prokers.id })
        .from(prokers)
        .where(
          and(
            eq(prokers.lead_assistant_id, params.assistantId),
            or(
              eq(prokers.status, 'BERJALAN'),
              eq(prokers.status, 'PERLU_DILENGKAPI'),
              eq(prokers.status, 'PAUSED')
            )
          )
        ),
    ]);

    const roleSet = new Set<ProkerRole>();
    if (leadRows.length > 0) {
      roleSet.add('PENANGGUNG_JAWAB');
    }
    for (const row of memberRows) {
      const mapped = mapDisplayRoleToProkerRoleKey(row.prokerRole);
      if (mapped) {
        roleSet.add(mapped);
      }
    }
    const prokerRoles = Array.from(roleSet);

    const [jabatanPolicies, prokerPolicies, userPrefs] = await Promise.all([
      this.db
        .select()
        .from(notificationRolePolicies)
        .where(
          and(
            eq(notificationRolePolicies.scope_type, 'JABATAN'),
            eq(notificationRolePolicies.scope_key, params.jabatanId)
          )
        ),
      prokerRoles.length > 0
        ? this.db
            .select()
            .from(notificationRolePolicies)
            .where(
              and(
                eq(notificationRolePolicies.scope_type, 'PROKER_ROLE'),
                inArray(notificationRolePolicies.scope_key, prokerRoles)
              )
            )
        : Promise.resolve([]),
      this.db
        .select()
        .from(notificationUserPreferences)
        .where(eq(notificationUserPreferences.assistant_id, params.assistantId)),
    ]);

    const jabatanPolicyMap = new Map(
      jabatanPolicies.map((row) => [row.event_key, row])
    );
    const prefMap = new Map(userPrefs.map((row) => [row.event_key, row]));

    const items: NotificationPreferenceItemDto[] = [];
    for (const catalogItem of NOTIFICATION_EVENT_CATALOG) {
      if (catalogItem.scopeType === 'JABATAN') {
        if (!isJabatanEventRelevantToPermissions(catalogItem.key, params.permissions)) {
          continue;
        }
        const policy = jabatanPolicyMap.get(catalogItem.key) ?? null;
        const resolved = resolveEffectiveNotificationChannels({
          catalogItem,
          policy,
          preference: prefMap.get(catalogItem.key) ?? null,
        });
        items.push({
          event_key: catalogItem.key,
          code: catalogItem.code,
          module: catalogItem.module,
          scope_type: catalogItem.scopeType,
          label: catalogItem.label,
          description: catalogItem.description,
          in_app_enabled: resolved.inApp,
          push_enabled: resolved.push,
          policy_in_app_allowed: resolved.policyInAppAllowed,
          policy_push_allowed: resolved.policyPushAllowed,
        });
      } else {
        // PROKER_ROLE: only show if user holds at least one proker role
        if (prokerRoles.length === 0) {
          continue;
        }
        const matchingPolicies = prokerPolicies.filter(
          (p) => p.event_key === catalogItem.key
        );
        const aggregatedPolicy =
          matchingPolicies.length > 0
            ? {
                in_app_enabled: matchingPolicies.some((p) => p.in_app_enabled),
                push_enabled: matchingPolicies.some((p) => p.push_enabled),
              }
            : null;
        const resolved = resolveEffectiveNotificationChannels({
          catalogItem,
          policy: aggregatedPolicy,
          preference: prefMap.get(catalogItem.key) ?? null,
        });
        items.push({
          event_key: catalogItem.key,
          code: catalogItem.code,
          module: catalogItem.module,
          scope_type: catalogItem.scopeType,
          label: catalogItem.label,
          description: catalogItem.description,
          in_app_enabled: resolved.inApp,
          push_enabled: resolved.push,
          policy_in_app_allowed: resolved.policyInAppAllowed,
          policy_push_allowed: resolved.policyPushAllowed,
        });
      }
    }

    return {
      canManageSelf,
      prokerRoles,
      items,
    };
  }
}
