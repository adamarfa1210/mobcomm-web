import type {
  JabatanAccessLevel,
  JabatanRuleKey,
  ProkerRole,
} from '@mobcomm/shared';
import { and, eq } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import {
  agentTokens,
  assistants,
  jabatanPermissions,
  jabatanPositions,
  prokerMembers,
  prokerRolePermissions,
  type AgentTokenRow,
  type AssistantRow,
  type JabatanPositionRow,
} from '../db/schema.js';
import { hashSessionToken } from '../middleware/auth.js';
import { AuditLogService } from '../services/audit.service.js';
import type {
  RealtimeEventBus,
  RealtimeTopic,
} from '../services/realtime.service.js';

export interface McpActorContext {
  token: AgentTokenRow;
  assistant: AssistantRow;
  jabatan: JabatanPositionRow;
  permissions: Record<string, string>;
  prokerMemberships: Map<
    string,
    { proker_role: string | null; proker_division_id: string | null }
  >;
  prokerRolePermissions: Map<string, Record<string, string>>;
  performedBy: string;
}

export type ResolveMcpActorResult =
  | { ok: true; actor: McpActorContext }
  | { ok: false; status: 401 | 403; error: string; message: string };

export async function resolveMcpActor(
  db: AppDatabase,
  rawToken: string | null,
  options: { recordUsage?: boolean } = {}
): Promise<ResolveMcpActorResult> {
  if (!rawToken) {
    return {
      ok: false,
      status: 401,
      error: 'UNAUTHORIZED',
      message: 'Bearer token MCP wajib disertakan pada header Authorization',
    };
  }

  const tokenHash = hashSessionToken(rawToken);
  const rows = await db
    .select({
      token: agentTokens,
      assistant: assistants,
      jabatan: jabatanPositions,
    })
    .from(agentTokens)
    .innerJoin(assistants, eq(agentTokens.assistant_id, assistants.id))
    .innerJoin(jabatanPositions, eq(assistants.jabatan_id, jabatanPositions.id))
    .where(eq(agentTokens.token_hash, tokenHash));

  const match = rows[0];
  if (!match || !match.token.is_active || match.token.revoked_at !== null) {
    return {
      ok: false,
      status: 401,
      error: 'UNAUTHORIZED',
      message: 'Token MCP tidak valid atau telah dicabut',
    };
  }

  if (match.token.expires_at && match.token.expires_at <= new Date()) {
    return {
      ok: false,
      status: 401,
      error: 'UNAUTHORIZED',
      message: 'Token OAuth MCP telah kedaluwarsa, silakan refresh atau login ulang',
    };
  }

  if (match.assistant.status !== 'Aktif' || !match.assistant.profile_completed) {
    return {
      ok: false,
      status: 403,
      error: 'FORBIDDEN',
      message:
        'Akun asisten tidak aktif atau belum menyelesaikan onboarding profil',
    };
  }

  const [permRows, memberRows, prokerPermRows] = await Promise.all([
    db
      .select()
      .from(jabatanPermissions)
      .where(eq(jabatanPermissions.jabatan_id, match.jabatan.id)),
    db
      .select()
      .from(prokerMembers)
      .where(eq(prokerMembers.assistant_id, match.assistant.id)),
    db.select().from(prokerRolePermissions),
  ]);

  const permissions: Record<string, string> = {};
  for (const row of permRows) {
    permissions[row.rule_key] = row.access_level;
  }

  if (permissions['mcp.access'] !== 'ALLOWED') {
    return {
      ok: false,
      status: 403,
      error: 'FORBIDDEN',
      message: `Jabatan (${match.jabatan.name}) dibatasi dari akses MCP (mcp.access = DENIED)`,
    };
  }

  const prokerMemberships = new Map<
    string,
    { proker_role: string | null; proker_division_id: string | null }
  >();
  for (const m of memberRows) {
    prokerMemberships.set(m.proker_id, {
      proker_role: m.proker_role,
      proker_division_id: m.proker_division_id,
    });
  }

  const prokerRolePermsMap = new Map<string, Record<string, string>>();
  for (const row of prokerPermRows) {
    const roleMap = prokerRolePermsMap.get(row.proker_role) ?? {};
    roleMap[row.rule_key] = row.access_level;
    prokerRolePermsMap.set(row.proker_role, roleMap);
  }

  if (options.recordUsage ?? true) {
    await db
      .update(agentTokens)
      .set({ last_used_at: new Date() })
      .where(eq(agentTokens.id, match.token.id));
  }

  return {
    ok: true,
    actor: {
      token: match.token,
      assistant: match.assistant,
      jabatan: match.jabatan,
      permissions,
      prokerMemberships,
      prokerRolePermissions: prokerRolePermsMap,
      performedBy: `mcp:${match.assistant.nim}:${match.token.name}`,
    },
  };
}

export function hasJabatanAccess(
  actor: McpActorContext,
  ruleKey: JabatanRuleKey,
  allowedLevels: readonly JabatanAccessLevel[]
): boolean {
  const level = actor.permissions[ruleKey] as JabatanAccessLevel | undefined;
  return Boolean(level && allowedLevels.includes(level));
}

export function getProkerKanbanLevel(
  actor: McpActorContext,
  prokerId: string
): string | null {
  const membership = actor.prokerMemberships.get(prokerId);
  if (!membership?.proker_role) {
    return null;
  }
  const rolePerms = actor.prokerRolePermissions.get(membership.proker_role);
  return rolePerms?.['proker.kanban'] ?? null;
}

function mapDisplayRoleToProkerRoleKey(
  displayRole: string | null
): ProkerRole | null {
  switch (displayRole) {
    case 'Penanggung Jawab':
      return 'PENANGGUNG_JAWAB';
    case 'Inti':
      return 'INTI';
    case 'Kepala Divisi':
      return 'KEPALA_DIVISI';
    case 'Staff Divisi':
      return 'STAFF_DIVISI';
    default:
      return null;
  }
}

export async function resolveProkerActorAccess(
  db: AppDatabase,
  prokerId: string,
  leadAssistantId: string,
  actor: McpActorContext
) {
  const memberRows = await db
    .select()
    .from(prokerMembers)
    .where(
      and(
        eq(prokerMembers.proker_id, prokerId),
        eq(prokerMembers.assistant_id, actor.assistant.id)
      )
    );

  const member = memberRows[0] ?? null;
  const isLead = leadAssistantId === actor.assistant.id;
  const effectiveDisplayRole = isLead
    ? 'Penanggung Jawab'
    : (member?.proker_role ?? null);
  const roleKey = mapDisplayRoleToProkerRoleKey(effectiveDisplayRole);
  const rolePerms = roleKey ? actor.prokerRolePermissions.get(roleKey) : null;
  const panitiaAccess = rolePerms?.['proker.panitia'] ?? null;
  const kanbanAccess = rolePerms?.['proker.kanban'] ?? null;

  const canManagePanitia = panitiaAccess === 'CRUD';
  const canCreateTask =
    kanbanAccess === 'CREATE_AND_APPROVE' ||
    kanbanAccess === 'MANAGE_DIVISION_TASKS';
  const canHideOrDeleteTask =
    kanbanAccess === 'CREATE_AND_APPROVE' ||
    kanbanAccess === 'MANAGE_DIVISION_TASKS';
  const canViewAllDivisions =
    kanbanAccess === 'CREATE_AND_APPROVE' ||
    actor.permissions['proker.manager'] === 'ALLOWED';

  return {
    member,
    effectiveDisplayRole,
    roleKey,
    panitiaAccess,
    kanbanAccess,
    canManagePanitia,
    canCreateTask,
    canHideOrDeleteTask,
    canViewAllDivisions,
  };
}

export function mcpToolSuccess(data: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

export function mcpToolError(code: string, message: string, status = 400) {
  return {
    isError: true,
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify({ error: code, status, message }),
      },
    ],
  };
}

export async function recordMcpMutation(
  db: AppDatabase,
  realtimeBus: RealtimeEventBus,
  actor: McpActorContext,
  params: {
    entityType: string;
    entityId: string;
    action: string;
    topics: RealtimeTopic[];
    details?: Record<string, unknown>;
  }
): Promise<void> {
  const auditService = new AuditLogService(db);
  await auditService.record({
    entity_type: params.entityType,
    entity_id: params.entityId,
    action: params.action,
    performed_by: actor.performedBy,
    details: params.details ?? null,
  });

  if (params.topics.length > 0) {
    realtimeBus.publish({
      topics: params.topics,
      path: '/mcp',
      method: 'POST',
      ts: Date.now(),
    });
  }
}
