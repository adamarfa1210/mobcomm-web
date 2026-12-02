import {
  ALL_DIVISIONS_SENTINEL,
  type ProkerRole,
  type ProkerRuleKey,
} from '@mobcomm/shared';
import { and, eq } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import { DEFAULT_PROKER_ROLE_PERMISSIONS } from '../db/index.js';
import {
  prokerMembers,
  prokerRolePermissions,
  type ProkerMemberRow,
} from '../db/schema.js';

export const ALL_DIVISIONS_BADGE = {
  id: ALL_DIVISIONS_SENTINEL,
  name: 'Semua Divisi',
  color: '#475569',
} as const;

export function mapDisplayRoleToProkerRoleKey(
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

export interface ProkerMemberAccess {
  member: ProkerMemberRow | null;
  effectiveDisplayRole: string | null;
  roleKey: ProkerRole | null;
  isOversightNonMember: boolean;
  panitiaAccess: string | null;
  panitiaAddAccess: string | null;
  kanbanVisibility: string | null;
  kanbanAccess: string | null;
  allDivisionsTaskAccess: string | null;
  progressVisibility: string | null;
  progressManage: string | null;
  calendarVisibility: string | null;
  calendarManage: string | null;
  settingsAccess: string | null;
  canViewPanitia: boolean;
  canManagePanitia: boolean;
  canAddPanitia: boolean;
  canViewKanban: boolean;
  canViewAllDivisionsKanban: boolean;
  canCreateTask: boolean;
  canDirectChangeStatus: boolean;
  canApproveProgress: boolean;
  canHideOrDeleteTask: boolean;
  canSubmitProgress: boolean;
  canCreateAllDivisionsTask: boolean;
  canManageAllDivisionsTask: boolean;
  canSubmitAllDivisionsTask: boolean;
  canViewProgress: boolean;
  canViewAllDivisionsProgress: boolean;
  canManageProgress: boolean;
  canViewCalendar: boolean;
  canViewAllDivisionsCalendar: boolean;
  canManageCalendar: boolean;
  canViewSettings: boolean;
  canManageSettings: boolean;
  allowedTaskDivisionIds: string[];
}

function getDefaultProkerRuleLevel(
  roleKey: ProkerRole,
  ruleKey: ProkerRuleKey
): string | null {
  return (
    DEFAULT_PROKER_ROLE_PERMISSIONS.find(
      (r) => r.proker_role === roleKey && r.rule_key === ruleKey
    )?.access_level ?? null
  );
}

export async function resolveProkerMemberAccess(params: {
  db: AppDatabase;
  prokerId: string;
  leadAssistantId: string;
  assistantId: string;
  jabatanPermissions: Record<string, string>;
  divisions: ReadonlyArray<{ id: string }>;
  preloadedRolePerms?: ReadonlyArray<{
    proker_role: string;
    rule_key: string;
    access_level: string;
  }>;
}): Promise<ProkerMemberAccess> {
  const {
    db,
    prokerId,
    leadAssistantId,
    assistantId,
    jabatanPermissions,
    divisions,
    preloadedRolePerms,
  } = params;

  const memberRows = await db
    .select()
    .from(prokerMembers)
    .where(
      and(
        eq(prokerMembers.proker_id, prokerId),
        eq(prokerMembers.assistant_id, assistantId)
      )
    );

  const member = memberRows[0] ?? null;
  const isLead = leadAssistantId === assistantId;
  const effectiveDisplayRole = isLead
    ? 'Penanggung Jawab'
    : (member?.proker_role ?? null);
  const roleKey = mapDisplayRoleToProkerRoleKey(effectiveDisplayRole);

  if (roleKey) {
    const rolePerms =
      preloadedRolePerms ?? (await db.select().from(prokerRolePermissions));

    const ruleMap = new Map<string, string>();
    for (const rp of rolePerms) {
      if (rp.proker_role === roleKey) {
        ruleMap.set(rp.rule_key, rp.access_level);
      }
    }

    const rule = (key: ProkerRuleKey): string | null =>
      ruleMap.get(key) ?? getDefaultProkerRuleLevel(roleKey, key);

    const panitiaAccess = rule('proker.panitia');
    const panitiaAddAccess = rule('proker.panitia.add');
    const kanbanVisibility = rule('proker.kanban.visibility');
    const kanbanAccess = rule('proker.kanban');
    const allDivisionsTaskAccess = rule('proker.kanban.all_divisions_task');
    const progressVisibility = rule('proker.progress.visibility');
    const progressManage = rule('proker.progress.manage');
    const calendarVisibility = rule('proker.calendar.visibility');
    const calendarManage = rule('proker.calendar.manage');
    const settingsAccess = rule('proker.settings');

    const canViewPanitia = panitiaAccess !== 'HIDDEN';
    const canManagePanitia = canViewPanitia && panitiaAccess === 'CRUD';
    const canAddPanitia = canViewPanitia && panitiaAddAccess === 'ALLOWED';

    const canViewKanban = kanbanVisibility !== 'HIDDEN';
    const canViewAllDivisionsKanban = kanbanVisibility === 'ALL_DIVISIONS';
    const canCreateTask =
      canViewKanban &&
      (kanbanAccess === 'CREATE_AND_APPROVE' ||
        kanbanAccess === 'MANAGE_DIVISION_TASKS');
    const canDirectChangeStatus =
      canViewKanban &&
      (kanbanAccess === 'CREATE_AND_APPROVE' ||
        kanbanAccess === 'MANAGE_DIVISION_TASKS');
    const canApproveProgress =
      canViewKanban &&
      (kanbanAccess === 'CREATE_AND_APPROVE' ||
        kanbanAccess === 'MANAGE_DIVISION_TASKS');
    const canHideOrDeleteTask =
      canViewKanban &&
      (kanbanAccess === 'CREATE_AND_APPROVE' ||
        kanbanAccess === 'MANAGE_DIVISION_TASKS');
    const canSubmitProgress =
      canViewKanban && kanbanAccess !== 'VIEW_ONLY' && kanbanAccess !== null;

    const canManageAllDivisionsTask =
      canViewKanban && allDivisionsTaskAccess === 'MANAGE_AND_ACC';
    const canCreateAllDivisionsTask =
      canCreateTask &&
      (kanbanAccess === 'CREATE_AND_APPROVE' || canManageAllDivisionsTask);
    const canSubmitAllDivisionsTask =
      canViewKanban &&
      (allDivisionsTaskAccess === 'MANAGE_AND_ACC' ||
        allDivisionsTaskAccess === 'SUBMIT_PROGRESS');

    const canViewProgress = progressVisibility !== 'HIDDEN';
    const canViewAllDivisionsProgress =
      progressVisibility === 'ALL_DIVISIONS';
    const canManageProgress =
      canViewProgress && progressManage === 'MANAGE';

    const canViewCalendar = calendarVisibility !== 'HIDDEN';
    const canViewAllDivisionsCalendar =
      calendarVisibility === 'ALL_DIVISIONS';
    const canManageCalendar =
      canViewCalendar && calendarManage === 'MANAGE';

    const canViewSettings = settingsAccess !== 'HIDDEN';
    const canManageSettings = canViewSettings && settingsAccess === 'CRUD';

    const allowedTaskDivisionIds = !canCreateTask
      ? []
      : kanbanAccess === 'CREATE_AND_APPROVE'
        ? divisions.map((d) => d.id)
        : member?.proker_division_id
          ? [member.proker_division_id]
          : [];

    return {
      member,
      effectiveDisplayRole,
      roleKey,
      isOversightNonMember: false,
      panitiaAccess,
      panitiaAddAccess,
      kanbanVisibility,
      kanbanAccess,
      allDivisionsTaskAccess,
      progressVisibility,
      progressManage,
      calendarVisibility,
      calendarManage,
      settingsAccess,
      canViewPanitia,
      canManagePanitia,
      canAddPanitia,
      canViewKanban,
      canViewAllDivisionsKanban,
      canCreateTask,
      canDirectChangeStatus,
      canApproveProgress,
      canHideOrDeleteTask,
      canSubmitProgress,
      canCreateAllDivisionsTask,
      canManageAllDivisionsTask,
      canSubmitAllDivisionsTask,
      canViewProgress,
      canViewAllDivisionsProgress,
      canManageProgress,
      canViewCalendar,
      canViewAllDivisionsCalendar,
      canManageCalendar,
      canViewSettings,
      canManageSettings,
      allowedTaskDivisionIds,
    };
  }

  // Non-member or unconfigured member ("Belum Diatur"):
  // Never grant committee mutation rights on Kanban/Panitia; only Admin / Proker Manager gets oversight.
  const isSystemAdmin = jabatanPermissions['settings.access'] === 'ALLOWED';
  const isProkerManager = jabatanPermissions['proker.manager'] === 'ALLOWED';
  const hasOversight = !member && (isSystemAdmin || isProkerManager);

  return {
    member,
    effectiveDisplayRole: null,
    roleKey: null,
    isOversightNonMember: hasOversight,
    panitiaAccess: hasOversight ? 'VIEW_ONLY' : 'HIDDEN',
    panitiaAddAccess: 'DENIED',
    kanbanVisibility: hasOversight ? 'ALL_DIVISIONS' : 'HIDDEN',
    kanbanAccess: 'VIEW_ONLY',
    allDivisionsTaskAccess: 'VIEW_ONLY',
    progressVisibility: hasOversight ? 'ALL_DIVISIONS' : 'HIDDEN',
    progressManage: 'VIEW_ONLY',
    calendarVisibility: hasOversight ? 'ALL_DIVISIONS' : 'HIDDEN',
    calendarManage: 'VIEW_ONLY',
    settingsAccess: isSystemAdmin ? 'CRUD' : hasOversight ? 'VIEW_ONLY' : 'HIDDEN',
    canViewPanitia: hasOversight,
    canManagePanitia: false,
    canAddPanitia: false,
    canViewKanban: hasOversight,
    canViewAllDivisionsKanban: hasOversight,
    canCreateTask: false,
    canDirectChangeStatus: false,
    canApproveProgress: false,
    canHideOrDeleteTask: false,
    canSubmitProgress: false,
    canCreateAllDivisionsTask: false,
    canManageAllDivisionsTask: false,
    canSubmitAllDivisionsTask: false,
    canViewProgress: hasOversight,
    canViewAllDivisionsProgress: hasOversight,
    canManageProgress: false,
    canViewCalendar: hasOversight,
    canViewAllDivisionsCalendar: hasOversight,
    canManageCalendar: false,
    canViewSettings: hasOversight,
    canManageSettings: !member && isSystemAdmin,
    allowedTaskDivisionIds: [],
  };
}
