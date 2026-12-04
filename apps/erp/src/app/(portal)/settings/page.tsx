'use client';

import type {
  AdminMcpTokenDto,
  CalendarCategoryColor,
  CalendarCategoryDto,
  JabatanAccessLevel,
  JabatanCategory,
  JabatanRuleKey,
  NotificationEventCatalogItem,
  NotificationRolePolicyDto,
  ProkerAccessLevel,
  ProkerRole,
  ProkerRuleKey,
} from '@mobcomm/shared';
import {
  Bell,
  Briefcase,
  Calendar,
  ChevronDown,
  ChevronRight,
  GripVertical,
  Layers,
  Plus,
  Tag,
  Trash2,
  Wallet,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/components/providers/auth-provider';
import {
  AttendanceSettingsSection,
  type AttendanceSettingsMeetingPerm,
} from '@/components/settings/attendance-settings-section';
import { SoftModal } from '@/components/ui/soft-modal';
import { UnderlineTabs } from '@/components/ui/underline-tabs';
import {
  CALENDAR_CATEGORY_COLOR_OPTIONS,
  getCalendarCategoryColorStyle,
} from '@/lib/calendar-categories';
import { invalidateTopics, useRealtimeQuery } from '@/lib/realtime-cache';

interface JabatanPosition {
  id: string;
  name: string;
  description: string | null;
  category: JabatanCategory;
  sort_order: number;
  exclude_from_count: boolean;
  is_system: boolean;
  assistant_count: number;
}

interface LabDivision {
  id: string;
  name: string;
  description: string | null;
  sort_order: number;
  assistant_count: number;
}

const JABATAN_CATEGORY_LABELS: Record<JabatanCategory, string> = {
  INTI: 'Inti',
  KEPALA_DIVISI: 'Kepala Divisi',
  STAFF_DIVISI: 'Staff Divisi',
};

const JABATAN_CATEGORY_BADGES: Record<JabatanCategory, string> = {
  INTI: 'bg-[#EFF6FF] text-[#2563EB]',
  KEPALA_DIVISI: 'bg-[#ECFDF5] text-[#15803D]',
  STAFF_DIVISI: 'bg-[#F3F4F6] text-[#4B5563]',
};

interface JabatanPermissionItem {
  id: string;
  jabatan_id: string;
  rule_key: JabatanRuleKey;
  access_level: JabatanAccessLevel;
}

interface ProkerRolePermissionItem {
  id: string;
  proker_role: ProkerRole;
  rule_key: ProkerRuleKey;
  access_level: ProkerAccessLevel;
}

type SettingsSectionId =
  | 'master-asisten'
  | 'master-jabatan'
  | 'master-divisi'
  | 'proker-manager'
  | 'proker-role'
  | 'kas-asisten'
  | 'kalender-lab'
  | 'absensi-draft'
  | 'berita-internal'
  | 'reset-pw-cms'
  | 'settings-access'
  | 'notifikasi'
  | 'google-calendar-mcp';

interface RuleDefinition {
  ruleKey: JabatanRuleKey;
  title: string;
  options: ReadonlyArray<{ value: JabatanAccessLevel; label: string }>;
  defaultFallback?: JabatanAccessLevel;
}

const STANDARD_MODULE_OPTIONS: ReadonlyArray<{
  value: JabatanAccessLevel;
  label: string;
}> = [
  { value: 'CRUD', label: 'CRUD Penuh (Kelola Data)' },
  { value: 'VIEW_ONLY', label: 'Lihat Saja (View Only)' },
  { value: 'HIDDEN', label: 'Tidak Diizinkan (Sembunyikan)' },
];

const ALLOW_DENY_OPTIONS: ReadonlyArray<{
  value: JabatanAccessLevel;
  label: string;
}> = [
  { value: 'ALLOWED', label: 'Diizinkan' },
  { value: 'DENIED', label: 'Tidak Diizinkan' },
];

const SETTINGS_ACCESS_OPTIONS: ReadonlyArray<{
  value: JabatanAccessLevel;
  label: string;
}> = [
  { value: 'ALLOWED', label: 'Diizinkan (Tampil di Sidebar)' },
  { value: 'HIDDEN', label: 'Tidak Diizinkan (Sembunyikan)' },
];

const ADMIN_VISIBILITY_OPTIONS: ReadonlyArray<{
  value: JabatanAccessLevel;
  label: string;
}> = [
  { value: 'ALLOWED', label: 'Diizinkan (Bisa Tampilkan Admin)' },
  { value: 'DENIED', label: 'Tidak Diizinkan (Admin Tersembunyi)' },
];

function reorderIdList(
  ids: readonly string[],
  draggedId: string,
  targetId: string
): string[] | null {
  const fromIdx = ids.indexOf(draggedId);
  const toIdx = ids.indexOf(targetId);
  if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return null;
  const next = [...ids];
  const [moved] = next.splice(fromIdx, 1);
  if (!moved) return null;
  next.splice(toIdx, 0, moved);
  return next;
}

const PROKER_ROLE_LABELS: Record<ProkerRole, string> = {
  PENANGGUNG_JAWAB: 'Penanggung Jawab (Ketua Pelaksana)',
  INTI: 'Inti (Sekretaris / Bendahara Proker)',
  KEPALA_DIVISI: 'Kepala Divisi',
  STAFF_DIVISI: 'Staff Divisi',
};

interface ProkerRuleGroup {
  groupTitle: string;
  rules: ReadonlyArray<{
    ruleKey: ProkerRuleKey;
    title: string;
    defaultFallback: ProkerAccessLevel;
    options: ReadonlyArray<{ value: ProkerAccessLevel; label: string }>;
  }>;
}

const PROKER_RULE_GROUPS: readonly ProkerRuleGroup[] = [
  {
    groupTitle: 'Panitia Proker (/proker/[id]/panitia)',
    rules: [
      {
        ruleKey: 'proker.panitia',
        title: 'Master Panitia — Akses Halaman, Edit & Keluarkan Anggota',
        defaultFallback: 'VIEW_ONLY',
        options: [
          { value: 'CRUD', label: 'CRUD Penuh (Edit & Keluarkan)' },
          { value: 'VIEW_ONLY', label: 'Lihat Saja (View Only)' },
          { value: 'HIDDEN', label: 'Tidak Diizinkan (Sembunyikan Tab)' },
        ],
      },
      {
        ruleKey: 'proker.panitia.add',
        title: 'Tombol "+ Tambah Panitia" (Tambah Anggota Baru)',
        defaultFallback: 'DENIED',
        options: [
          { value: 'ALLOWED', label: 'Diizinkan (+ Tambah Panitia)' },
          { value: 'DENIED', label: 'Tidak Diizinkan' },
        ],
      },
    ],
  },
  {
    groupTitle: 'Kanban & Jobdesk (/proker/[id])',
    rules: [
      {
        ruleKey: 'proker.kanban.visibility',
        title: 'Visibilitas Papan Kanban & Filter Divisi',
        defaultFallback: 'OWN_DIVISION',
        options: [
          { value: 'ALL_DIVISIONS', label: 'Lihat Semua Divisi' },
          { value: 'OWN_DIVISION', label: 'Hanya Divisi Sendiri' },
          { value: 'HIDDEN', label: 'Tidak Diizinkan (Sembunyikan Board)' },
        ],
      },
      {
        ruleKey: 'proker.kanban',
        title: 'Task Kanban & ACC Progres (Penugasan Per Divisi)',
        defaultFallback: 'SUBMIT_PROGRESS',
        options: [
          { value: 'CREATE_AND_APPROVE', label: 'Buat Task & ACC Progres' },
          { value: 'MANAGE_DIVISION_TASKS', label: 'Kelola Task Divisi' },
          { value: 'SUBMIT_PROGRESS', label: 'Ajukan Perubahan Status' },
          { value: 'VIEW_ONLY', label: 'Lihat Saja (View Only)' },
        ],
      },
      {
        ruleKey: 'proker.kanban.all_divisions_task',
        title: 'Jobdesk Kategori "Semua Divisi" (Opsi Default Proker)',
        defaultFallback: 'VIEW_ONLY',
        options: [
          { value: 'MANAGE_AND_ACC', label: 'Kelola & ACC Task Semua Divisi' },
          {
            value: 'SUBMIT_PROGRESS',
            label: 'Bisa Ajukan Perubahan Status / ACC',
          },
          { value: 'VIEW_ONLY', label: 'View Only (Reminder Saja)' },
        ],
      },
    ],
  },
  {
    groupTitle: 'Progress Jobdesk (/proker/[id]/progress — 2 Lapisan)',
    rules: [
      {
        ruleKey: 'proker.progress.visibility',
        title: 'Lapisan 1 — Visibilitas Kartu & Divisi Lain',
        defaultFallback: 'OWN_DIVISION',
        options: [
          { value: 'ALL_DIVISIONS', label: 'Lihat Semua Divisi' },
          { value: 'OWN_DIVISION', label: 'Hanya Divisi Sendiri' },
          { value: 'HIDDEN', label: 'Tidak Diizinkan (Sembunyikan Tab)' },
        ],
      },
      {
        ruleKey: 'proker.progress.manage',
        title: 'Lapisan 2 — Hak Kelola & ACC dari Ringkasan Progress',
        defaultFallback: 'VIEW_ONLY',
        options: [
          { value: 'MANAGE', label: 'Kelola & ACC Tugas' },
          { value: 'VIEW_ONLY', label: 'Lihat Saja (View Only)' },
        ],
      },
    ],
  },
  {
    groupTitle: 'Calendar Proker (/proker/[id]/calendar — 2 Lapisan)',
    rules: [
      {
        ruleKey: 'proker.calendar.visibility',
        title: 'Lapisan 1 — Visibilitas Agenda & Filter Divisi',
        defaultFallback: 'OWN_DIVISION',
        options: [
          { value: 'ALL_DIVISIONS', label: 'Lihat Semua Divisi' },
          { value: 'OWN_DIVISION', label: 'Hanya Divisi Sendiri' },
          { value: 'HIDDEN', label: 'Tidak Diizinkan (Sembunyikan Tab)' },
        ],
      },
      {
        ruleKey: 'proker.calendar.manage',
        title: 'Lapisan 2 — Hak Kelola Tenggat Agenda Task',
        defaultFallback: 'VIEW_ONLY',
        options: [
          { value: 'MANAGE', label: 'Kelola Tenggat Agenda' },
          { value: 'VIEW_ONLY', label: 'Lihat Saja (View Only)' },
        ],
      },
    ],
  },
  {
    groupTitle: 'Settings Proker (/proker/[id]/settings)',
    rules: [
      {
        ruleKey: 'proker.settings',
        title: 'Akses Pengaturan, Divisi, Status & Hapus Proker',
        defaultFallback: 'HIDDEN',
        options: [
          { value: 'CRUD', label: 'Kelola Penuh (CRUD & Hapus)' },
          { value: 'VIEW_ONLY', label: 'Lihat Saja (View Only)' },
          { value: 'HIDDEN', label: 'Tidak Diizinkan (Sembunyikan Tab)' },
        ],
      },
    ],
  },
];

function getSelectSemanticTextClass(value: string): string {
  switch (value) {
    case 'CRUD':
    case 'ALLOWED':
    case 'CREATE_AND_APPROVE':
    case 'ALL_DIVISIONS':
    case 'MANAGE_AND_ACC':
    case 'MANAGE':
      return 'text-[#15803D]';
    case 'MANAGE_DIVISION_TASKS':
    case 'OWN_DIVISION':
      return 'text-[#2563EB]';
    case 'VIEW_ONLY':
    case 'SUBMIT_PROGRESS':
      return 'text-[#B45309]';
    case 'HIDDEN':
    case 'DENIED':
    default:
      return 'text-[#DC2626]';
  }
}

export default function SettingsRbacPage() {
  const { user, permissions, loading: authLoading, refreshAuth } = useAuth();
  const canAccessSettings = permissions['settings.access'] === 'ALLOWED';
  const canManageIntegrasi = permissions['settings.integrasi'] === 'ALLOWED';
  const canManageJabatan = permissions['master.jabatan'] === 'CRUD';
  const canManageCalendarCategories =
    permissions['kalender.kategori'] === 'ALLOWED';
  const canManageAttendanceLocations =
    permissions['absensi.lokasi'] === 'ALLOWED';
  const canManageNotifSettings =
    permissions['notifikasi.settings'] === 'ALLOWED';
  const [activeSection, setActiveSection] =
    useState<SettingsSectionId>('master-asisten');
  const [expandedRule, setExpandedRule] = useState<string>('master.asisten');
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // 15AD Modal Tambah / Edit Jabatan
  const [jabatanModalOpen, setJabatanModalOpen] = useState(false);
  const [editingJabatan, setEditingJabatan] =
    useState<JabatanPosition | null>(null);
  const [jabatanName, setJabatanName] = useState('');
  const [jabatanDesc, setJabatanDesc] = useState('');
  const [jabatanCategory, setJabatanCategory] =
    useState<JabatanCategory>('INTI');
  const [jabatanExcludeFromCount, setJabatanExcludeFromCount] = useState(false);
  const [jabatanSubmitting, setJabatanSubmitting] = useState(false);

  // Drag & Drop Sort Order State (Master Jabatan & Master Divisi)
  const [orderedJabatanIds, setOrderedJabatanIds] = useState<string[] | null>(
    null
  );
  const [draggingJabatanId, setDraggingJabatanId] = useState<string | null>(
    null
  );
  const [dragOverJabatanId, setDragOverJabatanId] = useState<string | null>(
    null
  );
  const [orderedDivisionIds, setOrderedDivisionIds] = useState<string[] | null>(
    null
  );
  const [draggingDivisionId, setDraggingDivisionId] = useState<string | null>(
    null
  );
  const [dragOverDivisionId, setDragOverDivisionId] = useState<string | null>(
    null
  );

  // 15AE Modal Konfirmasi Hapus Jabatan
  const [deletingJabatan, setDeletingJabatan] =
    useState<JabatanPosition | null>(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);

  // Master Divisi Modals
  const [divisionModalOpen, setDivisionModalOpen] = useState(false);
  const [editingDivision, setEditingDivision] = useState<LabDivision | null>(
    null
  );
  const [divisionName, setDivisionName] = useState('');
  const [divisionDesc, setDivisionDesc] = useState('');
  const [divisionSubmitting, setDivisionSubmitting] = useState(false);
  const [deletingDivision, setDeletingDivision] = useState<LabDivision | null>(
    null
  );
  const [deleteDivisionSubmitting, setDeleteDivisionSubmitting] =
    useState(false);

  // Google Calendar Config Modal
  const [calConfigModalOpen, setCalConfigModalOpen] = useState(false);
  const [calIdInput, setCalIdInput] = useState('');
  const [calEmailInput, setCalEmailInput] = useState('');
  const [calSaving, setCalSaving] = useState(false);

  // 15AF Monitoring & Force Revoke Token MCP
  const [revokingMcpToken, setRevokingMcpToken] =
    useState<AdminMcpTokenDto | null>(null);
  const [revokingMcpSubmitting, setRevokingMcpSubmitting] = useState(false);

  // Kategori Agenda Kalender Lab Modals & Drag-Drop (07-E2)
  const [calCategoryModalOpen, setCalCategoryModalOpen] = useState(false);
  const [editingCalCategory, setEditingCalCategory] =
    useState<CalendarCategoryDto | null>(null);
  const [calCategoryName, setCalCategoryName] = useState('');
  const [calCategoryColor, setCalCategoryColor] =
    useState<CalendarCategoryColor>('blue');
  const [calCategorySubmitting, setCalCategorySubmitting] = useState(false);
  const [deletingCalCategory, setDeletingCalCategory] =
    useState<CalendarCategoryDto | null>(null);
  const [deleteCalCategorySubmitting, setDeleteCalCategorySubmitting] =
    useState(false);
  const [orderedCalCategoryIds, setOrderedCalCategoryIds] = useState<
    string[] | null
  >(null);
  const [draggingCalCategoryId, setDraggingCalCategoryId] = useState<
    string | null
  >(null);
  const [dragOverCalCategoryId, setDragOverCalCategoryId] = useState<
    string | null
  >(null);

  // Pengaturan Nominal Uang Kas (07-E1)
  const [duesAmountInput, setDuesAmountInput] = useState('15000');
  const [duesPeriodSaving, setDuesPeriodSaving] = useState(false);

  // Notifikasi & Policy Matrix (M17)
  const [notifPolicyTab, setNotifPolicyTab] = useState<'jabatan' | 'proker'>(
    'jabatan'
  );
  const [selectedPolicyJabatanId, setSelectedPolicyJabatanId] =
    useState<string>('');
  const [selectedPolicyProkerRole, setSelectedPolicyProkerRole] =
    useState<ProkerRole>('PENANGGUNG_JAWAB');
  const [savingNotifPolicyKey, setSavingNotifPolicyKey] = useState<string | null>(
    null
  );

  const {
    data: rbacData,
    isLoading: rbacLoading,
    refresh: refreshRbac,
  } = useRealtimeQuery<{
    jabatan_positions: JabatanPosition[];
    lab_divisions: LabDivision[];
    jabatan_permissions: JabatanPermissionItem[];
    proker_role_permissions: ProkerRolePermissionItem[];
    meeting_role_permissions?: AttendanceSettingsMeetingPerm[];
  }>(canAccessSettings ? '/api/settings/rbac' : null, {
    topics: ['settings'],
    staleTimeMs: 4000,
  });

  const {
    data: calConfigData,
    isLoading: calLoading,
    refresh: refreshCalConfig,
  } = useRealtimeQuery<{
    config?: { calendar_id: string; account_email: string };
  }>(canAccessSettings ? '/api/calendar/config' : null, {
    topics: ['settings', 'calendar'],
    staleTimeMs: 4000,
  });

  const {
    data: mcpTokensData,
    isLoading: mcpTokensLoading,
    refresh: refreshMcpTokens,
  } = useRealtimeQuery<{ tokens: AdminMcpTokenDto[] }>(
    canAccessSettings &&
      canManageIntegrasi &&
      activeSection === 'google-calendar-mcp'
      ? '/api/settings/mcp-tokens'
      : null,
    {
      topics: ['settings', 'profile'],
      staleTimeMs: 4000,
    }
  );
  const adminMcpTokens = mcpTokensData?.tokens ?? [];

  const {
    data: calCategoriesData,
    isLoading: calCategoriesLoading,
    refresh: refreshCalCategories,
  } = useRealtimeQuery<{ categories: CalendarCategoryDto[] }>(
    canAccessSettings ? '/api/calendar/categories' : null,
    {
      topics: ['calendar', 'settings'],
      staleTimeMs: 4000,
    }
  );

  const {
    data: notifPoliciesData,
    isLoading: notifPoliciesLoading,
    refresh: refreshNotifPolicies,
  } = useRealtimeQuery<{
    catalog: NotificationEventCatalogItem[];
    jabatan_positions: JabatanPosition[];
    proker_roles: ProkerRole[];
    policies: NotificationRolePolicyDto[];
  }>(
    canAccessSettings &&
      canManageNotifSettings &&
      activeSection === 'notifikasi'
      ? '/api/settings/notifications/policies'
      : null,
    {
      topics: ['settings', 'notifications'],
      staleTimeMs: 4000,
    }
  );

  const {
    data: duesPeriodData,
    isLoading: duesPeriodLoading,
    refresh: refreshDuesPeriod,
  } = useRealtimeQuery<{
    period: {
      period_key: string;
      label: string;
      start_month: string;
      months_count: number;
      monthly_amount: number;
      is_active: boolean;
    };
  }>(canAccessSettings ? '/api/finance/dues/period' : null, {
    topics: ['finance', 'settings'],
    staleTimeMs: 4000,
  });

  useEffect(() => {
    if (duesPeriodData?.period?.monthly_amount !== undefined) {
      setDuesAmountInput(String(duesPeriodData.period.monthly_amount));
    }
  }, [duesPeriodData?.period?.monthly_amount]);

  async function handleSaveDuesPeriod(e: React.FormEvent) {
    e.preventDefault();
    if (!duesPeriodData?.period) return;

    const parsedAmount = Number(duesAmountInput.replace(/[^0-9]/g, ''));
    if (!Number.isInteger(parsedAmount) || parsedAmount < 1000) {
      setFeedback({
        type: 'error',
        text: 'Nominal iuran kas per bulan minimal Rp 1.000',
      });
      return;
    }

    setDuesPeriodSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/finance/dues/period', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          period_key: duesPeriodData.period.period_key,
          monthly_amount: parsedAmount,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data?.message ?? 'Gagal menyimpan nominal iuran kas',
        });
        return;
      }

      invalidateTopics(['finance', 'dashboard', 'settings']);
      await refreshDuesPeriod();
      setFeedback({
        type: 'success',
        text: `Nominal iuran kas periode ${duesPeriodData.period.period_key} diperbarui menjadi Rp ${parsedAmount.toLocaleString('id-ID')}/bulan.`,
      });
    } finally {
      setDuesPeriodSaving(false);
    }
  }

  async function handleAdminRevokeMcpToken() {
    if (!revokingMcpToken) return;
    setRevokingMcpSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/settings/mcp-tokens/${revokingMcpToken.id}`,
        {
          method: 'DELETE',
          credentials: 'include',
        }
      );
      const data = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data?.message ?? 'Gagal mencabut token MCP',
        });
        return;
      }
      setRevokingMcpToken(null);
      setFeedback({
        type: 'success',
        text: 'Token MCP asisten berhasil dicabut.',
      });
      invalidateTopics(['settings', 'profile']);
      await refreshMcpTokens();
    } finally {
      setRevokingMcpSubmitting(false);
    }
  }

  const loading = rbacLoading || calLoading;
  const jabatanPositions = useMemo(
    () => rbacData?.jabatan_positions ?? [],
    [rbacData]
  );
  const labDivisions = useMemo(
    () => rbacData?.lab_divisions ?? [],
    [rbacData]
  );
  const calendarCategories = useMemo(
    () => calCategoriesData?.categories ?? [],
    [calCategoriesData]
  );

  useEffect(() => {
    setOrderedJabatanIds(null);
    setOrderedDivisionIds(null);
  }, [rbacData]);

  useEffect(() => {
    setOrderedCalCategoryIds(null);
  }, [calCategoriesData]);

  const displayedCalendarCategories = useMemo(() => {
    if (!orderedCalCategoryIds) return calendarCategories;
    const map = new Map(calendarCategories.map((c) => [c.id, c]));
    return orderedCalCategoryIds
      .map((id) => map.get(id))
      .filter((item): item is CalendarCategoryDto => Boolean(item));
  }, [calendarCategories, orderedCalCategoryIds]);

  const displayedJabatanPositions = useMemo(() => {
    if (!orderedJabatanIds) return jabatanPositions;
    const map = new Map(jabatanPositions.map((j) => [j.id, j]));
    return orderedJabatanIds
      .map((id) => map.get(id))
      .filter((item): item is JabatanPosition => Boolean(item));
  }, [jabatanPositions, orderedJabatanIds]);

  const displayedLabDivisions = useMemo(() => {
    if (!orderedDivisionIds) return labDivisions;
    const map = new Map(labDivisions.map((d) => [d.id, d]));
    return orderedDivisionIds
      .map((id) => map.get(id))
      .filter((item): item is LabDivision => Boolean(item));
  }, [labDivisions, orderedDivisionIds]);

  async function submitEntityReorder(
    endpoint: string,
    orderedIds: string[],
    resetOptimistic: () => void,
    successText: string
  ) {
    setFeedback(null);
    const res = await fetch(endpoint, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ ordered_ids: orderedIds }),
    });
    if (!res.ok) {
      resetOptimistic();
      const data = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      setFeedback({
        type: 'error',
        text: data?.message ?? 'Gagal menyimpan urutan baru',
      });
      return;
    }
    invalidateTopics(['settings', 'assistants', 'dashboard']);
    await refreshRbac();
    setFeedback({ type: 'success', text: successText });
  }
  const jabatanPermissions = useMemo(
    () => rbacData?.jabatan_permissions ?? [],
    [rbacData]
  );
  const prokerPermissions = useMemo(
    () => rbacData?.proker_role_permissions ?? [],
    [rbacData]
  );
  const meetingRolePermissions = useMemo(
    () => rbacData?.meeting_role_permissions ?? [],
    [rbacData]
  );
  const calendarConfig = calConfigData?.config ?? {
    calendar_id: 'mobcomm-lab-2026@telkomuniversity.ac.id',
    account_email: 'mobcomm.telkom@gmail.com',
  };

  async function loadRbac() {
    invalidateTopics(['settings', 'auth', 'assistants', 'calendar']);
    await Promise.all([
      refreshRbac(),
      refreshCalConfig(),
      refreshCalCategories(),
    ]);
  }

  function getJabatanPermissionLevel(
    jabatanId: string,
    ruleKey: JabatanRuleKey,
    fallback: JabatanAccessLevel = 'VIEW_ONLY'
  ): JabatanAccessLevel {
    const found = jabatanPermissions.find(
      (p) => p.jabatan_id === jabatanId && p.rule_key === ruleKey
    );
    return found?.access_level ?? fallback;
  }

  function getProkerPermissionLevel(
    role: ProkerRole,
    ruleKey: ProkerRuleKey,
    fallback: ProkerAccessLevel = 'VIEW_ONLY'
  ): ProkerAccessLevel {
    const found = prokerPermissions.find(
      (p) => p.proker_role === role && p.rule_key === ruleKey
    );
    return found?.access_level ?? fallback;
  }

  async function handleUpdateJabatanPermission(
    jabatanId: string,
    ruleKey: JabatanRuleKey,
    accessLevel: JabatanAccessLevel
  ) {
    setFeedback(null);
    const res = await fetch('/api/settings/rbac/jabatan', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        jabatan_id: jabatanId,
        rule_key: ruleKey,
        access_level: accessLevel,
      }),
    });

    if (!res.ok) {
      const data = (await res.json()) as { message?: string };
      setFeedback({
        type: 'error',
        text: data.message ?? 'Gagal memperbarui hak akses jabatan',
      });
      return;
    }

    await loadRbac();
    await refreshAuth();
    setFeedback({
      type: 'success',
      text: 'Pengaturan hak akses Jabatan berhasil diperbarui.',
    });
  }

  async function handleUpdateProkerPermission(
    prokerRole: ProkerRole,
    ruleKey: ProkerRuleKey,
    accessLevel: ProkerAccessLevel
  ) {
    setFeedback(null);
    const res = await fetch('/api/settings/rbac/proker-role', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        proker_role: prokerRole,
        rule_key: ruleKey,
        access_level: accessLevel,
      }),
    });

    if (!res.ok) {
      const data = (await res.json()) as { message?: string };
      setFeedback({
        type: 'error',
        text: data.message ?? 'Gagal memperbarui hak akses Role Proker',
      });
      return;
    }

    invalidateTopics(['prokers', 'settings']);
    await loadRbac();
    setFeedback({
      type: 'success',
      text: 'Pengaturan hak akses Role Proker berhasil diperbarui.',
    });
  }

  function openCreateJabatan() {
    setEditingJabatan(null);
    setJabatanName('');
    setJabatanDesc('');
    setJabatanCategory('INTI');
    setJabatanExcludeFromCount(false);
    setJabatanModalOpen(true);
  }

  function openEditJabatan(jab: JabatanPosition) {
    setEditingJabatan(jab);
    setJabatanName(jab.name);
    setJabatanDesc(jab.description ?? '');
    setJabatanCategory(jab.category ?? 'INTI');
    setJabatanExcludeFromCount(Boolean(jab.exclude_from_count));
    setJabatanModalOpen(true);
  }

  async function handleSaveJabatan() {
    if (jabatanName.trim().length < 2) {
      setFeedback({
        type: 'error',
        text: 'Nama jabatan minimal 2 karakter',
      });
      return;
    }

    setJabatanSubmitting(true);
    setFeedback(null);
    try {
      const url = editingJabatan
        ? `/api/settings/jabatan/${editingJabatan.id}`
        : '/api/settings/jabatan';
      const method = editingJabatan ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          name: jabatanName.trim(),
          description: jabatanDesc.trim() || null,
          category: jabatanCategory,
          exclude_from_count: jabatanExcludeFromCount,
        }),
      });

      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.message ?? 'Gagal menyimpan Master Jabatan',
        });
        return;
      }

      setJabatanModalOpen(false);
      setFeedback({
        type: 'success',
        text: editingJabatan
          ? 'Master Jabatan berhasil diperbarui.'
          : 'Master Jabatan baru berhasil ditambahkan.',
      });
      await loadRbac();
    } finally {
      setJabatanSubmitting(false);
    }
  }

  async function handleConfirmDeleteJabatan() {
    if (!deletingJabatan) return;
    setDeleteSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/settings/jabatan/${deletingJabatan.id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.message ?? 'Gagal menghapus jabatan',
        });
        setDeletingJabatan(null);
        return;
      }
      setDeletingJabatan(null);
      setFeedback({
        type: 'success',
        text: `Jabatan ${deletingJabatan.name} berhasil dihapus.`,
      });
      await loadRbac();
    } finally {
      setDeleteSubmitting(false);
    }
  }

  function openCreateDivision() {
    setEditingDivision(null);
    setDivisionName('');
    setDivisionDesc('');
    setDivisionModalOpen(true);
  }

  function openEditDivision(div: LabDivision) {
    setEditingDivision(div);
    setDivisionName(div.name);
    setDivisionDesc(div.description ?? '');
    setDivisionModalOpen(true);
  }

  async function handleSaveDivision() {
    if (divisionName.trim().length < 2) {
      setFeedback({
        type: 'error',
        text: 'Nama divisi minimal 2 karakter',
      });
      return;
    }

    setDivisionSubmitting(true);
    setFeedback(null);
    try {
      const url = editingDivision
        ? `/api/settings/divisions/${editingDivision.id}`
        : '/api/settings/divisions';
      const method = editingDivision ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          name: divisionName.trim(),
          description: divisionDesc.trim() || null,
        }),
      });

      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.message ?? 'Gagal menyimpan Master Divisi',
        });
        return;
      }

      setDivisionModalOpen(false);
      setFeedback({
        type: 'success',
        text: editingDivision
          ? 'Master Divisi berhasil diperbarui.'
          : 'Master Divisi baru berhasil ditambahkan.',
      });
      await loadRbac();
    } finally {
      setDivisionSubmitting(false);
    }
  }

  async function handleConfirmDeleteDivision() {
    if (!deletingDivision) return;
    setDeleteDivisionSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/settings/divisions/${deletingDivision.id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.message ?? 'Gagal menghapus divisi',
        });
        setDeletingDivision(null);
        return;
      }
      setDeletingDivision(null);
      setFeedback({
        type: 'success',
        text: `Divisi ${deletingDivision.name} berhasil dihapus.`,
      });
      await loadRbac();
    } finally {
      setDeleteDivisionSubmitting(false);
    }
  }

  function openCreateCalCategory() {
    setEditingCalCategory(null);
    setCalCategoryName('');
    setCalCategoryColor('blue');
    setCalCategoryModalOpen(true);
  }

  function openEditCalCategory(cat: CalendarCategoryDto) {
    setEditingCalCategory(cat);
    setCalCategoryName(cat.name);
    setCalCategoryColor(cat.color);
    setCalCategoryModalOpen(true);
  }

  async function handleSaveCalCategory() {
    if (calCategoryName.trim().length < 2) {
      setFeedback({
        type: 'error',
        text: 'Nama kategori agenda minimal 2 karakter',
      });
      return;
    }

    setCalCategorySubmitting(true);
    setFeedback(null);
    try {
      const url = editingCalCategory
        ? `/api/calendar/categories/${editingCalCategory.id}`
        : '/api/calendar/categories';
      const method = editingCalCategory ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          name: calCategoryName.trim(),
          color: calCategoryColor,
        }),
      });

      const data = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data?.message ?? 'Gagal menyimpan kategori agenda kalender',
        });
        return;
      }

      setCalCategoryModalOpen(false);
      setFeedback({
        type: 'success',
        text: editingCalCategory
          ? 'Kategori agenda kalender berhasil diperbarui.'
          : 'Kategori agenda kalender baru berhasil ditambahkan.',
      });
      invalidateTopics(['calendar', 'settings', 'dashboard']);
      await refreshCalCategories();
    } finally {
      setCalCategorySubmitting(false);
    }
  }

  async function handleConfirmDeleteCalCategory() {
    if (!deletingCalCategory) return;
    setDeleteCalCategorySubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/calendar/categories/${deletingCalCategory.id}`,
        {
          method: 'DELETE',
          credentials: 'include',
        }
      );
      const data = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data?.message ?? 'Gagal menghapus kategori agenda',
        });
        setDeletingCalCategory(null);
        return;
      }
      const deletedName = deletingCalCategory.name;
      setDeletingCalCategory(null);
      setFeedback({
        type: 'success',
        text: `Kategori "${deletedName}" dihapus dari daftar pilihan. Agenda lama tetap aman.`,
      });
      invalidateTopics(['calendar', 'settings', 'dashboard']);
      await refreshCalCategories();
    } finally {
      setDeleteCalCategorySubmitting(false);
    }
  }

  async function submitCalCategoryReorder(orderedIds: string[]) {
    setFeedback(null);
    const res = await fetch('/api/calendar/categories/reorder', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ ordered_ids: orderedIds }),
    });
    if (!res.ok) {
      setOrderedCalCategoryIds(null);
      const data = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      setFeedback({
        type: 'error',
        text: data?.message ?? 'Gagal menyimpan urutan kategori kalender',
      });
      return;
    }
    invalidateTopics(['calendar', 'settings', 'dashboard']);
    await refreshCalCategories();
    setFeedback({
      type: 'success',
      text: 'Urutan kategori agenda Kalender Lab berhasil diperbarui.',
    });
  }

  async function handleSaveCalendarConfig() {
    if (!calIdInput.trim() || !calEmailInput.trim()) return;
    setCalSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/calendar/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          calendar_id: calIdInput.trim(),
          account_email: calEmailInput.trim(),
        }),
      });
      if (res.ok) {
        setCalConfigModalOpen(false);
        setFeedback({
          type: 'success',
          text: 'Konfigurasi Google Calendar Lab berhasil diperbarui.',
        });
        await loadRbac();
      }
    } finally {
      setCalSaving(false);
    }
  }

  function renderJabatanRuleAccordion(def: RuleDefinition) {
    const isExpanded = expandedRule === def.ruleKey;
    return (
      <div
        key={def.ruleKey}
        className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-white"
      >
        <button
          type="button"
          onClick={() =>
            setExpandedRule((prev) =>
              prev === def.ruleKey ? '' : def.ruleKey
            )
          }
          className="flex w-full items-center justify-between px-4 py-3.5 text-left transition-colors hover:bg-[#F8F9FA]"
        >
          <span className="text-[13px] font-bold text-[#111827]">
            {def.title}
          </span>
          {isExpanded ? (
            <ChevronDown className="h-4 w-4 text-[#4B5563]" strokeWidth={1.75} />
          ) : (
            <ChevronRight
              className="h-4 w-4 text-[#6B7280]"
              strokeWidth={1.75}
            />
          )}
        </button>

        {isExpanded ? (
          <div className="divide-y divide-[#EAECF0] border-t border-[#EAECF0] px-4">
            {jabatanPositions.map((jab) => {
              const currentLevel = getJabatanPermissionLevel(
                jab.id,
                def.ruleKey,
                def.defaultFallback ?? def.options[0]?.value ?? 'VIEW_ONLY'
              );
              return (
                <div
                  key={jab.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <span className="text-[13px] font-medium text-[#111827]">
                    {jab.name}
                  </span>
                  <select
                    aria-label={`Izin ${def.title} untuk ${jab.name}`}
                    value={currentLevel}
                    onChange={(e) =>
                      void handleUpdateJabatanPermission(
                        jab.id,
                        def.ruleKey,
                        e.target.value as JabatanAccessLevel
                      )
                    }
                    className={`h-9 w-full rounded-lg border border-[#D1D5DB] bg-white px-3 text-[12px] font-semibold focus:border-[#2563EB] focus:outline-none sm:w-[240px] ${getSelectSemanticTextClass(
                      currentLevel
                    )}`}
                  >
                    {def.options.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    );
  }

  function renderSidebarLink(
    id: SettingsSectionId,
    label: string,
    defaultRule: string
  ) {
    const active = activeSection === id;
    return (
      <button
        type="button"
        onClick={() => {
          setActiveSection(id);
          setExpandedRule(defaultRule);
        }}
        className={`border-l-2 py-1 pl-2.5 text-left text-[13px] transition-colors ${
          active
            ? 'border-[#111827] font-semibold text-[#111827]'
            : 'border-transparent font-normal text-[#6B7280] hover:text-[#111827]'
        }`}
      >
        {label}
      </button>
    );
  }

  if (!authLoading && user && !canAccessSettings) {
    return (
      <div className="rounded-xl border border-[#FEE2E2] bg-[#FEF2F2] p-6">
        <h1 className="text-[16px] font-bold text-[#991B1B]">
          Akses Settings &amp; RBAC Ditolak
        </h1>
        <p className="mt-1.5 text-[13px] text-[#7F1D1D]">
          Jabatan Anda ({user.jabatan.name}) tidak memiliki izin untuk mengakses
          halaman Settings &amp; Hak Akses. Hubungi Admin atau Koordinator Lab
          jika diperlukan.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[22px] font-bold tracking-tight text-[#111827]">
          Settings &amp; Hak Akses
        </h1>
        <button
          type="button"
          onClick={() => {
            void loadRbac();
            setFeedback({
              type: 'success',
              text: 'Seluruh perubahan konfigurasi RBAC telah tersinkronisasi.',
            });
          }}
          className="inline-flex h-9 items-center rounded-lg bg-[#1E242B] px-4 text-[13px] font-semibold text-white hover:bg-[#111827]"
        >
          Simpan Perubahan
        </button>
      </div>

      {feedback ? (
        <div
          className={`rounded-lg px-4 py-2.5 text-[13px] font-medium ${
            feedback.type === 'success'
              ? 'bg-[#ECFDF5] text-[#15803D]'
              : 'bg-[#FEF2F2] text-[#DC2626]'
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      {/* Layout Sidebar Internal Tanpa Top Navbar (07-A..07-F) */}
      <div className="flex flex-col gap-8 md:flex-row">
        <aside className="w-full shrink-0 space-y-5 border-b border-[#E5E7EB] pb-4 md:w-[210px] md:border-r md:border-b-0 md:pr-5 md:pb-0">
          <div>
            <div className="mb-2 text-[11px] font-medium text-[#9CA3AF]">
              Master — Hak Akses CRUD
            </div>
            <div className="flex flex-col items-start gap-1.5">
              {renderSidebarLink(
                'master-asisten',
                'Master Asisten',
                'master.asisten'
              )}
              {renderSidebarLink(
                'master-jabatan',
                'Master Jabatan',
                'master.jabatan'
              )}
              {renderSidebarLink(
                'master-divisi',
                'Master Divisi',
                'master.divisi'
              )}
            </div>
          </div>

          <div>
            <div className="mb-2 text-[11px] font-medium text-[#9CA3AF]">
              Program Kerja — Hak Akses
            </div>
            <div className="flex flex-col items-start gap-1.5">
              {renderSidebarLink(
                'proker-manager',
                'Manager (Penyedia)',
                'proker.manager'
              )}
              {renderSidebarLink(
                'proker-role',
                'Panitia & Kanban',
                'proker.panitia'
              )}
            </div>
          </div>

          <div>
            <div className="mb-2 text-[11px] font-medium text-[#9CA3AF]">
              Modul Lainnya — Hak Akses
            </div>
            <div className="flex flex-col items-start gap-1.5">
              {renderSidebarLink('kas-asisten', 'Kas Asisten', 'kas.asisten')}
              {renderSidebarLink(
                'kalender-lab',
                'Kalender Lab',
                'kalender.lab'
              )}
              {renderSidebarLink(
                'absensi-draft',
                'Absensi & Draft',
                'kalender.qr'
              )}
              {renderSidebarLink(
                'berita-internal',
                'Berita Internal',
                'berita.kelola'
              )}
            </div>
          </div>

          <div>
            <div className="mb-2 text-[11px] font-medium text-[#9CA3AF]">
              Integrasi &amp; Sistem
            </div>
            <div className="flex flex-col items-start gap-1.5">
              {renderSidebarLink(
                'reset-pw-cms',
                'Reset PW & CMS',
                'reset_pw.acc'
              )}
              {renderSidebarLink(
                'settings-access',
                'Akses Settings Sidebar',
                'settings.access'
              )}
              {renderSidebarLink(
                'notifikasi',
                'Notifikasi & Policy',
                'notifikasi.manage_self'
              )}
              {renderSidebarLink(
                'google-calendar-mcp',
                'Google Calendar & MCP',
                'settings.integrasi'
              )}
            </div>
          </div>
        </aside>

        <div className="min-w-0 flex-1 space-y-4">
          {loading ? (
            <div className="py-12 text-center text-[13px] text-[#6B7280]">
              Memuat konfigurasi RBAC...
            </div>
          ) : null}

          {/* 07-A: Master Asisten */}
          {!loading && activeSection === 'master-asisten' ? (
            <div className="space-y-4">
              <h2 className="text-[15px] font-bold text-[#111827]">
                Master Asisten — Pengaturan Hak Akses
              </h2>
              {renderJabatanRuleAccordion({
                ruleKey: 'master.asisten',
                title: 'Hak Akses Tabel & Data Asisten (/asisten)',
                options: STANDARD_MODULE_OPTIONS,
              })}
              {renderJabatanRuleAccordion({
                ruleKey: 'master.asisten_admin',
                title: 'Melihat Status Admin di Master Asisten (/asisten)',
                options: ADMIN_VISIBILITY_OPTIONS,
                defaultFallback: 'DENIED',
              })}
            </div>
          ) : null}

          {/* 07-B: Master Jabatan */}
          {!loading && activeSection === 'master-jabatan' ? (
            <div className="space-y-4">
              <h2 className="text-[15px] font-bold text-[#111827]">
                Master Jabatan — Daftar &amp; Hak Akses
              </h2>

              <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[13px] font-bold text-[#111827]">
                      Daftar Master Jabatan Kepengurusan
                    </h3>
                    {canManageJabatan ? (
                      <p className="text-[11px] text-[#6B7280]">
                        Seret baris ke atas/bawah untuk mengatur urutan jabatan di Master Asisten.
                      </p>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={openCreateJabatan}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#D1D5DB] bg-white px-3 text-[12px] font-semibold text-[#111827] hover:bg-[#F8F9FA]"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Tambah Jabatan</span>
                  </button>
                </div>

                <div className="divide-y divide-[#EAECF0]">
                  {displayedJabatanPositions.map((jab) => (
                    <div
                      key={jab.id}
                      draggable={canManageJabatan}
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', jab.id);
                        setDraggingJabatanId(jab.id);
                      }}
                      onDragOver={(e) => {
                        if (!canManageJabatan) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        if (dragOverJabatanId !== jab.id) {
                          setDragOverJabatanId(jab.id);
                        }
                      }}
                      onDragLeave={() => {
                        if (dragOverJabatanId === jab.id) {
                          setDragOverJabatanId(null);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const sourceId =
                          draggingJabatanId ||
                          e.dataTransfer.getData('text/plain');
                        setDraggingJabatanId(null);
                        setDragOverJabatanId(null);
                        if (!canManageJabatan || !sourceId || sourceId === jab.id) {
                          return;
                        }
                        const currentIds = displayedJabatanPositions.map((item) => item.id);
                        const nextIds = reorderIdList(currentIds, sourceId, jab.id);
                        if (!nextIds) return;
                        setOrderedJabatanIds(nextIds);
                        void submitEntityReorder(
                          '/api/settings/jabatan/reorder',
                          nextIds,
                          () => setOrderedJabatanIds(null),
                          'Urutan Master Jabatan berhasil diperbarui.'
                        );
                      }}
                      onDragEnd={() => {
                        setDraggingJabatanId(null);
                        setDragOverJabatanId(null);
                      }}
                      className={`flex flex-wrap items-center justify-between gap-2 py-2.5 text-[13px] transition-colors ${
                        canManageJabatan ? 'cursor-grab active:cursor-grabbing' : ''
                      } ${
                        draggingJabatanId === jab.id ? 'opacity-50' : ''
                      } ${
                        dragOverJabatanId === jab.id && draggingJabatanId !== jab.id
                          ? 'border-t-2 border-t-[#2563EB] bg-[#EFF6FF]/40'
                          : ''
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        {canManageJabatan ? (
                          <GripVertical
                            className="h-4 w-4 shrink-0 text-[#9CA3AF]"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        ) : null}
                        <span className="font-medium text-[#111827]">
                          {jab.name}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            JABATAN_CATEGORY_BADGES[jab.category ?? 'INTI']
                          }`}
                        >
                          {JABATAN_CATEGORY_LABELS[jab.category ?? 'INTI']}
                        </span>
                        {jab.exclude_from_count ? (
                          <span className="rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-semibold text-[#B45309]">
                            Label Admin · Non-Total
                          </span>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-2 text-[12px] text-[#6B7280]">
                        <span>{jab.assistant_count} Asisten</span>
                        <span>·</span>
                        <button
                          type="button"
                          onClick={() => openEditJabatan(jab)}
                          className="font-medium text-[#374151] hover:text-[#111827] hover:underline"
                        >
                          Edit
                        </button>
                        <span>·</span>
                        <button
                          type="button"
                          onClick={() => setDeletingJabatan(jab)}
                          className="font-medium text-[#DC2626] hover:underline"
                        >
                          Hapus
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {renderJabatanRuleAccordion({
                ruleKey: 'master.jabatan',
                title: 'Hak Akses Kelola Master Jabatan (CRUD)',
                options: STANDARD_MODULE_OPTIONS,
              })}
            </div>
          ) : null}

          {/* 07-B2: Master Divisi */}
          {!loading && activeSection === 'master-divisi' ? (
            <div className="space-y-4">
              <h2 className="text-[15px] font-bold text-[#111827]">
                Master Divisi — Daftar Divisi Kepengurusan
              </h2>

              <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[13px] font-bold text-[#111827]">
                      Daftar Master Divisi Kepengurusan
                    </h3>
                    {canManageJabatan ? (
                      <p className="text-[11px] text-[#6B7280]">
                        Seret baris ke atas/bawah untuk mengatur urutan divisi (Kepala Divisi → Staff Divisi) di Master Asisten.
                      </p>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={openCreateDivision}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#D1D5DB] bg-white px-3 text-[12px] font-semibold text-[#111827] hover:bg-[#F8F9FA]"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Tambah Divisi</span>
                  </button>
                </div>

                {displayedLabDivisions.length === 0 ? (
                  <p className="py-6 text-center text-[13px] text-[#6B7280]">
                    Belum ada divisi kepengurusan yang terdaftar.
                  </p>
                ) : (
                  <div className="divide-y divide-[#EAECF0]">
                    {displayedLabDivisions.map((div) => (
                      <div
                        key={div.id}
                        draggable={canManageJabatan}
                        onDragStart={(e) => {
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', div.id);
                          setDraggingDivisionId(div.id);
                        }}
                        onDragOver={(e) => {
                          if (!canManageJabatan) return;
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                          if (dragOverDivisionId !== div.id) {
                            setDragOverDivisionId(div.id);
                          }
                        }}
                        onDragLeave={() => {
                          if (dragOverDivisionId === div.id) {
                            setDragOverDivisionId(null);
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const sourceId =
                            draggingDivisionId ||
                            e.dataTransfer.getData('text/plain');
                          setDraggingDivisionId(null);
                          setDragOverDivisionId(null);
                          if (!canManageJabatan || !sourceId || sourceId === div.id) {
                            return;
                          }
                          const currentIds = displayedLabDivisions.map((item) => item.id);
                          const nextIds = reorderIdList(currentIds, sourceId, div.id);
                          if (!nextIds) return;
                          setOrderedDivisionIds(nextIds);
                          void submitEntityReorder(
                            '/api/settings/divisions/reorder',
                            nextIds,
                            () => setOrderedDivisionIds(null),
                            'Urutan Master Divisi berhasil diperbarui.'
                          );
                        }}
                        onDragEnd={() => {
                          setDraggingDivisionId(null);
                          setDragOverDivisionId(null);
                        }}
                        className={`flex flex-wrap items-center justify-between gap-2 py-2.5 text-[13px] transition-colors ${
                          canManageJabatan ? 'cursor-grab active:cursor-grabbing' : ''
                        } ${
                          draggingDivisionId === div.id ? 'opacity-50' : ''
                        } ${
                          dragOverDivisionId === div.id && draggingDivisionId !== div.id
                            ? 'border-t-2 border-t-[#2563EB] bg-[#EFF6FF]/40'
                            : ''
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          {canManageJabatan ? (
                            <GripVertical
                              className="h-4 w-4 shrink-0 text-[#9CA3AF]"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          ) : null}
                          <div className="min-w-0">
                            <div className="font-medium text-[#111827]">
                              {div.name}
                            </div>
                            {div.description ? (
                              <div className="truncate text-[11px] text-[#6B7280]">
                                {div.description}
                              </div>
                            ) : null}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 text-[12px] text-[#6B7280]">
                          <span>{div.assistant_count} Asisten</span>
                          <span>·</span>
                          <button
                            type="button"
                            onClick={() => openEditDivision(div)}
                            className="font-medium text-[#374151] hover:text-[#111827] hover:underline"
                          >
                            Edit
                          </button>
                          <span>·</span>
                          <button
                            type="button"
                            onClick={() => setDeletingDivision(div)}
                            className="font-medium text-[#DC2626] hover:underline"
                          >
                            Hapus
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {/* 07-C: Manager (Penyedia) */}
          {!loading && activeSection === 'proker-manager' ? (
            <div className="space-y-4">
              <h2 className="text-[15px] font-bold text-[#111827]">
                Program Kerja — Manager (Penyedia Proker)
              </h2>
              {renderJabatanRuleAccordion({
                ruleKey: 'proker.manager',
                title:
                  'Sediakan Slot Proker & Tunjuk Ketua Pelaksana (Modal 15Q)',
                options: ALLOW_DENY_OPTIONS,
              })}
            </div>
          ) : null}

          {/* 07-D: Panitia, Kanban, Progress, Calendar & Settings (Role Proker) */}
          {!loading && activeSection === 'proker-role' ? (
            <div className="space-y-5">
              <h2 className="text-[15px] font-bold text-[#111827]">
                Program Kerja — Role Proker (Panitia, Kanban &amp; Fitur)
              </h2>

              {PROKER_RULE_GROUPS.map((group) => (
                <div key={group.groupTitle} className="space-y-2.5">
                  <div className="text-[11px] font-semibold tracking-wider text-[#6B7280] uppercase">
                    {group.groupTitle}
                  </div>
                  {group.rules.map((rule) => {
                    const isExpanded = expandedRule === rule.ruleKey;
                    return (
                      <div
                        key={rule.ruleKey}
                        className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-white"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedRule((prev) =>
                              prev === rule.ruleKey ? '' : rule.ruleKey
                            )
                          }
                          className="flex w-full items-center justify-between px-4 py-3.5 text-left hover:bg-[#F8F9FA]"
                        >
                          <span className="text-[13px] font-bold text-[#111827]">
                            {rule.title}
                          </span>
                          {isExpanded ? (
                            <ChevronDown className="h-4 w-4 shrink-0 text-[#4B5563]" />
                          ) : (
                            <ChevronRight className="h-4 w-4 shrink-0 text-[#6B7280]" />
                          )}
                        </button>
                        {isExpanded ? (
                          <div className="divide-y divide-[#EAECF0] border-t border-[#EAECF0] px-4">
                            {(
                              Object.keys(PROKER_ROLE_LABELS) as ProkerRole[]
                            ).map((role) => {
                              const level = getProkerPermissionLevel(
                                role,
                                rule.ruleKey,
                                rule.defaultFallback
                              );
                              return (
                                <div
                                  key={role}
                                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                                >
                                  <span className="text-[13px] font-medium text-[#111827]">
                                    {PROKER_ROLE_LABELS[role]}
                                  </span>
                                  <select
                                    aria-label={`Izin ${rule.ruleKey} ${role}`}
                                    value={level}
                                    onChange={(e) =>
                                      void handleUpdateProkerPermission(
                                        role,
                                        rule.ruleKey,
                                        e.target.value as ProkerAccessLevel
                                      )
                                    }
                                    className={`h-9 w-full rounded-lg border border-[#D1D5DB] bg-white px-3 text-[12px] font-semibold sm:w-[270px] ${getSelectSemanticTextClass(
                                      level
                                    )}`}
                                  >
                                    {rule.options.map((opt) => (
                                      <option key={opt.value} value={opt.value}>
                                        {opt.label}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              );
                            })}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          ) : null}

          {/* 07-E1: Kas Asisten */}
          {!loading && activeSection === 'kas-asisten' ? (
            <div className="space-y-4">
              <h2 className="text-[15px] font-bold text-[#111827]">
                Kas Asisten — Nominal Iuran &amp; Hak Akses
              </h2>

              <form
                onSubmit={handleSaveDuesPeriod}
                className="rounded-xl border border-[#E5E7EB] bg-white p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#F3F4F6] pb-3">
                  <div className="flex items-start gap-2.5">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#ECFDF5] text-[#15803D]">
                      <Wallet className="h-4 w-4" strokeWidth={1.75} />
                    </div>
                    <div>
                      <h3 className="text-[13px] font-bold text-[#111827]">
                        Pengaturan Nominal Uang Kas Bulanan
                      </h3>
                      <p className="mt-0.5 text-[12px] text-[#6B7280]">
                        {duesPeriodData?.period
                          ? `Periode Aktif ${duesPeriodData.period.period_key} (${duesPeriodData.period.months_count} bulan · ${duesPeriodData.period.label})`
                          : 'Memuat periode aktif...'}
                      </p>
                    </div>
                  </div>
                  {duesPeriodData?.period ? (
                    <span className="rounded-full bg-[#F3F4F6] px-2.5 py-1 text-[11px] font-semibold text-[#374151]">
                      Tarif Saat Ini: Rp{' '}
                      {duesPeriodData.period.monthly_amount.toLocaleString(
                        'id-ID'
                      )}
                      /bln
                    </span>
                  ) : null}
                </div>

                <div className="mt-3.5 flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="flex-1">
                    <label
                      htmlFor="settings-dues-amount"
                      className="mb-1.5 block text-[12px] font-semibold text-[#111827]"
                    >
                      Nominal Fixed per Bulan (Rp)
                    </label>
                    <input
                      id="settings-dues-amount"
                      type="number"
                      min={1000}
                      step={500}
                      disabled={duesPeriodLoading || duesPeriodSaving}
                      value={duesAmountInput}
                      onChange={(e) => setDuesAmountInput(e.target.value)}
                      placeholder="Contoh: 15000"
                      className="h-9 w-full rounded-lg border border-[#D1D5DB] bg-white px-3 text-[13px] text-[#111827] focus:border-[#2563EB] focus:outline-none disabled:bg-[#F9FAFB]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={
                      duesPeriodLoading ||
                      duesPeriodSaving ||
                      !duesPeriodData?.period
                    }
                    className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg bg-[#1E242B] px-4 text-[12px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
                  >
                    {duesPeriodSaving ? 'Menyimpan...' : 'Simpan Nominal Kas'}
                  </button>
                </div>

                <p className="mt-2.5 text-[11px] text-[#6B7280]">
                  Berlaku untuk pengajuan kategori Kas Asisten &amp; centang
                  baru ke depan. Riwayat bulan yang sudah lunas sebelumnya
                  tetap memakai nominal historis.
                </p>
              </form>

              {renderJabatanRuleAccordion({
                ruleKey: 'kas.asisten',
                title: 'Akses Halaman Kas Asisten (/keuangan) & Visibilitas Sidebar',
                options: STANDARD_MODULE_OPTIONS,
              })}
              {renderJabatanRuleAccordion({
                ruleKey: 'kas.pengajuan',
                title: 'Akses Halaman Pengajuan Kas (/keuangan/pengajuan)',
                options: ALLOW_DENY_OPTIONS,
              })}
            </div>
          ) : null}

          {/* 07-E2: Kalender Lab */}
          {!loading && activeSection === 'kalender-lab' ? (
            <div className="space-y-4">
              <h2 className="text-[15px] font-bold text-[#111827]">
                Kalender Lab — Kategori Agenda &amp; Hak Akses
              </h2>

              <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[13px] font-bold text-[#111827]">
                      Daftar Kategori Agenda Kalender Lab
                    </h3>
                    {canManageCalendarCategories ? (
                      <p className="text-[11px] text-[#6B7280]">
                        Seret baris ke atas/bawah untuk mengatur urutan kategori
                        di form Tambah Agenda. Warna badge kategori hanya diatur
                        dari sini.
                      </p>
                    ) : (
                      <p className="text-[11px] text-[#B45309]">
                        Jabatan Anda belum memiliki izin{' '}
                        <code>kalender.kategori = ALLOWED</code> untuk menambah,
                        mengubah, atau menghapus kategori.
                      </p>
                    )}
                  </div>
                  {canManageCalendarCategories ? (
                    <button
                      type="button"
                      onClick={openCreateCalCategory}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#D1D5DB] bg-white px-3 text-[12px] font-semibold text-[#111827] hover:bg-[#F8F9FA]"
                    >
                      <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>Tambah Kategori</span>
                    </button>
                  ) : null}
                </div>

                {calCategoriesLoading ? (
                  <p className="py-6 text-center text-[13px] text-[#6B7280]">
                    Memuat daftar kategori agenda...
                  </p>
                ) : displayedCalendarCategories.length === 0 ? (
                  <p className="py-6 text-center text-[13px] text-[#6B7280]">
                    Belum ada kategori agenda yang terdaftar.
                  </p>
                ) : (
                  <div className="divide-y divide-[#EAECF0]">
                    {displayedCalendarCategories.map((cat) => {
                      const colorStyle = getCalendarCategoryColorStyle(
                        cat.color
                      );
                      return (
                        <div
                          key={cat.id}
                          draggable={canManageCalendarCategories}
                          onDragStart={(e) => {
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('text/plain', cat.id);
                            setDraggingCalCategoryId(cat.id);
                          }}
                          onDragOver={(e) => {
                            if (!canManageCalendarCategories) return;
                            e.preventDefault();
                            e.dataTransfer.dropEffect = 'move';
                            if (dragOverCalCategoryId !== cat.id) {
                              setDragOverCalCategoryId(cat.id);
                            }
                          }}
                          onDragLeave={() => {
                            if (dragOverCalCategoryId === cat.id) {
                              setDragOverCalCategoryId(null);
                            }
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            const sourceId =
                              draggingCalCategoryId ||
                              e.dataTransfer.getData('text/plain');
                            setDraggingCalCategoryId(null);
                            setDragOverCalCategoryId(null);
                            if (
                              !canManageCalendarCategories ||
                              !sourceId ||
                              sourceId === cat.id
                            ) {
                              return;
                            }
                            const currentIds = displayedCalendarCategories.map(
                              (item) => item.id
                            );
                            const nextIds = reorderIdList(
                              currentIds,
                              sourceId,
                              cat.id
                            );
                            if (!nextIds) return;
                            setOrderedCalCategoryIds(nextIds);
                            void submitCalCategoryReorder(nextIds);
                          }}
                          onDragEnd={() => {
                            setDraggingCalCategoryId(null);
                            setDragOverCalCategoryId(null);
                          }}
                          className={`flex flex-wrap items-center justify-between gap-2 py-2.5 text-[13px] transition-colors ${
                            canManageCalendarCategories
                              ? 'cursor-grab active:cursor-grabbing'
                              : ''
                          } ${
                            draggingCalCategoryId === cat.id ? 'opacity-50' : ''
                          } ${
                            dragOverCalCategoryId === cat.id &&
                            draggingCalCategoryId !== cat.id
                              ? 'border-t-2 border-t-[#2563EB] bg-[#EFF6FF]/40'
                              : ''
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            {canManageCalendarCategories ? (
                              <GripVertical
                                className="h-4 w-4 shrink-0 text-[#9CA3AF]"
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                            ) : null}
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[12px] font-semibold ${colorStyle.badgeClass}`}
                            >
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ backgroundColor: colorStyle.dotColor }}
                              />
                              <span>{cat.name}</span>
                            </span>
                            <span className="text-[11px] text-[#6B7280]">
                              {colorStyle.label}
                            </span>
                          </div>

                          {canManageCalendarCategories ? (
                            <div className="flex items-center gap-2 text-[12px] text-[#6B7280]">
                              <button
                                type="button"
                                onClick={() => openEditCalCategory(cat)}
                                className="font-medium text-[#374151] hover:text-[#111827] hover:underline"
                              >
                                Edit
                              </button>
                              <span>·</span>
                              <button
                                type="button"
                                onClick={() => setDeletingCalCategory(cat)}
                                className="font-medium text-[#DC2626] hover:underline"
                              >
                                Hapus
                              </button>
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {renderJabatanRuleAccordion({
                ruleKey: 'kalender.lab',
                title: 'Kelola Agenda Kalender Lab (/kalender)',
                options: STANDARD_MODULE_OPTIONS,
              })}
              {renderJabatanRuleAccordion({
                ruleKey: 'kalender.kategori',
                title:
                  'Kelola Kategori & Warna Agenda Kalender Lab (/settings)',
                options: ALLOW_DENY_OPTIONS,
                defaultFallback: 'DENIED',
              })}
            </div>
          ) : null}

          {/* 07-E2B: Absensi QR, Geofencing & Draft */}
          {!loading && activeSection === 'absensi-draft' ? (
            <AttendanceSettingsSection
              jabatanPositions={jabatanPositions}
              jabatanPermissions={jabatanPermissions}
              meetingRolePermissions={meetingRolePermissions}
              canManageJabatan={canManageJabatan}
              canManageLocations={canManageAttendanceLocations}
              onUpdateJabatanPermission={handleUpdateJabatanPermission}
              onRefreshRbac={loadRbac}
              onFeedback={setFeedback}
            />
          ) : null}

          {/* 07-E3: Berita Internal */}
          {!loading && activeSection === 'berita-internal' ? (
            <div className="space-y-4">
              <h2 className="text-[15px] font-bold text-[#111827]">
                Berita Internal &amp; Kelola Berita — Hak Akses
              </h2>
              {renderJabatanRuleAccordion({
                ruleKey: 'berita.kelola',
                title: 'Kelola Berita & Prioritas (/berita/kelola)',
                options: STANDARD_MODULE_OPTIONS,
              })}
            </div>
          ) : null}

          {/* 07-F1: Reset PW & CMS */}
          {!loading && activeSection === 'reset-pw-cms' ? (
            <div className="space-y-4">
              <h2 className="text-[15px] font-bold text-[#111827]">
                Reset Password &amp; Profile CMS — Hak Akses
              </h2>
              {renderJabatanRuleAccordion({
                ruleKey: 'reset_pw.acc',
                title: 'Persetujuan Reset Password (/reset-password)',
                options: ALLOW_DENY_OPTIONS,
              })}
              {renderJabatanRuleAccordion({
                ruleKey: 'cms.manage',
                title: 'Pengelolaan Profile CMS (/cms)',
                options: STANDARD_MODULE_OPTIONS,
              })}
            </div>
          ) : null}

          {/* 07-F1B: Akses Menu Settings di Sidebar */}
          {!loading && activeSection === 'settings-access' ? (
            <div className="space-y-4">
              <h2 className="text-[15px] font-bold text-[#111827]">
                Akses Settings Sidebar — Hak Akses Per Jabatan
              </h2>
              {renderJabatanRuleAccordion({
                ruleKey: 'settings.access',
                title: 'Visibilitas Tombol Settings & RBAC di Sidebar (/settings)',
                options: SETTINGS_ACCESS_OPTIONS,
                defaultFallback: 'HIDDEN',
              })}
            </div>
          ) : null}

          {/* 07-F2: Google Calendar & MCP */}
          {!loading && activeSection === 'google-calendar-mcp' ? (
            <div className="space-y-4">
              <h2 className="text-[15px] font-bold text-[#111827]">
                Integrasi Google Calendar &amp; Token MCP Agent
              </h2>

              <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
                <div className="text-[13px] font-bold text-[#111827]">
                  Google Calendar API (Dinamis Per Periode)
                </div>
                <div className="mt-1 text-[12px] text-[#6B7280]">
                  Akun Terhubung: {calendarConfig.account_email} · Calendar ID:{' '}
                  {calendarConfig.calendar_id}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCalIdInput(calendarConfig.calendar_id);
                    setCalEmailInput(calendarConfig.account_email);
                    setCalConfigModalOpen(true);
                  }}
                  className="mt-3 inline-flex h-8 items-center rounded-lg border border-[#D1D5DB] bg-[#F8F9FA] px-3 text-[12px] font-semibold text-[#111827] hover:bg-[#F3F4F6]"
                >
                  Ganti Akun Calendar Lab
                </button>
              </div>

              {renderJabatanRuleAccordion({
                ruleKey: 'mcp.access',
                title:
                  'Hak Akses Buat Token MCP Pribadi di /profil (mcp.access)',
                options: ALLOW_DENY_OPTIONS,
                defaultFallback: 'ALLOWED',
              })}

              {renderJabatanRuleAccordion({
                ruleKey: 'settings.integrasi',
                title:
                  'Hak Akses Kelola Google Calendar, Monitoring Token MCP & Integrasi Sistem',
                options: ALLOW_DENY_OPTIONS,
              })}

              <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[13px] font-bold text-[#111827]">
                      Monitoring Token MCP Asisten (/mcp)
                    </div>
                    <p className="mt-0.5 text-[12px] text-[#6B7280]">
                      Pembuatan token dilakukan oleh masing-masing asisten di
                      halaman <strong>Profil Saya</strong> sesuai izin{' '}
                      <code>mcp.access</code>. Admin dapat memantau dan memaksa
                      revoke token dari sini.
                    </p>
                  </div>
                  <span className="rounded-full bg-[#EFF6FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#2563EB]">
                    {adminMcpTokens.filter((t) => t.is_active).length} aktif
                  </span>
                </div>

                {!canManageIntegrasi ? (
                  <p className="mt-3 text-[12px] text-[#B45309]">
                    Jabatan Anda tidak memiliki izin{' '}
                    <code>settings.integrasi = ALLOWED</code> untuk memantau
                    atau mencabut token asisten lain.
                  </p>
                ) : mcpTokensLoading ? (
                  <div className="py-6 text-center text-[12px] text-[#6B7280]">
                    Memuat daftar token MCP asisten...
                  </div>
                ) : adminMcpTokens.length === 0 ? (
                  <div className="mt-3 rounded-lg border border-dashed border-[#D1D5DB] bg-[#F8F9FA] px-4 py-6 text-center text-[12px] text-[#6B7280]">
                    Belum ada asisten yang membuat token MCP pribadi.
                  </div>
                ) : (
                  <div className="mt-3 divide-y divide-[#EAECF0] rounded-lg border border-[#EAECF0]">
                    {adminMcpTokens.map((tok) => (
                      <div
                        key={tok.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[13px] font-semibold text-[#111827]">
                              {tok.name}
                            </span>
                            <span className="text-[12px] text-[#4B5563]">
                              — {tok.assistant.full_name || tok.assistant.nim} (
                              {tok.assistant.nim})
                            </span>
                            {tok.assistant.jabatan_name ? (
                              <span className="rounded-full bg-[#F3F4F6] px-2 py-0.5 text-[10px] font-semibold text-[#4B5563]">
                                {tok.assistant.jabatan_name}
                              </span>
                            ) : null}
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                tok.auth_type === 'oauth'
                                  ? 'bg-[#EFF6FF] text-[#2563EB]'
                                  : 'bg-[#F3F4F6] text-[#4B5563]'
                              }`}
                            >
                              {tok.auth_type === 'oauth' ? 'OAuth 2.1' : 'Personal'}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                tok.is_active
                                  ? 'bg-[#ECFDF5] text-[#15803D]'
                                  : 'bg-[#F3F4F6] text-[#6B7280]'
                              }`}
                            >
                              {tok.is_active ? 'Aktif' : 'Dicabut'}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-[#6B7280]">
                            Prefix: <code>{tok.token_prefix}...</code> ·
                            Terakhir dipakai:{' '}
                            {tok.last_used_at
                              ? new Date(tok.last_used_at).toLocaleString(
                                  'id-ID',
                                  { dateStyle: 'medium', timeStyle: 'short' }
                                )
                              : 'Belum pernah'}
                          </div>
                        </div>

                        {tok.is_active ? (
                          <button
                            type="button"
                            onClick={() => setRevokingMcpToken(tok)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 text-[12px] font-semibold text-[#DC2626] hover:bg-[#FEE2E2]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Paksa Revoke</span>
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {/* M17: Notifikasi, Hak Ubah Sendiri & Policy Matrix Per Jabatan / Role Proker */}
          {!loading && activeSection === 'notifikasi' ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-[#2563EB]" strokeWidth={1.75} />
                <h2 className="text-[15px] font-bold text-[#111827]">
                  Notifikasi — RBAC &amp; Policy Per Jabatan / Role Proker
                </h2>
              </div>

              {renderJabatanRuleAccordion({
                ruleKey: 'notifikasi.manage_self',
                title:
                  'Hak Mengubah Status / Preferensi Notifikasi Akun Sendiri (/profil)',
                options: ALLOW_DENY_OPTIONS,
                defaultFallback: 'ALLOWED',
              })}

              {renderJabatanRuleAccordion({
                ruleKey: 'notifikasi.settings',
                title:
                  'Hak Mengelola Matriks Policy Notifikasi di Settings (/settings)',
                options: ALLOW_DENY_OPTIONS,
                defaultFallback: 'DENIED',
              })}

              <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[13px] font-bold text-[#111827]">
                      Matriks Policy Notifikasi Per Role
                    </div>
                    <p className="mt-0.5 text-[12px] text-[#6B7280]">
                      Atur event notifikasi mana saja yang diterima per Jabatan
                      kepengurusan dan per Role Kepanitiaan Proker.
                    </p>
                  </div>
                </div>

                {!canManageNotifSettings ? (
                  <p className="mt-3 text-[12px] text-[#6B7280]">
                    Jabatan Anda memerlukan izin{' '}
                    <code>notifikasi.settings = ALLOWED</code> untuk mengatur
                    matriks policy notifikasi.
                  </p>
                ) : notifPoliciesLoading && !notifPoliciesData ? (
                  <div className="py-8 text-center text-[12px] text-[#6B7280]">
                    Memuat matriks policy notifikasi...
                  </div>
                ) : (
                  <div className="mt-3 space-y-4">
                    <UnderlineTabs
                      tabs={[
                        { id: 'jabatan', label: 'Policy Per Jabatan' },
                        { id: 'proker', label: 'Policy Per Role Proker' },
                      ]}
                      activeTab={notifPolicyTab}
                      onTabChange={(tab) =>
                        setNotifPolicyTab(tab as 'jabatan' | 'proker')
                      }
                    />

                    {(() => {
                      const catalog = notifPoliciesData?.catalog ?? [];
                      const allPolicies = notifPoliciesData?.policies ?? [];
                      const positions =
                        notifPoliciesData?.jabatan_positions ?? [];
                      const activeJabatanId =
                        selectedPolicyJabatanId || positions[0]?.id || '';
                      const scopeType =
                        notifPolicyTab === 'jabatan'
                          ? 'JABATAN'
                          : 'PROKER_ROLE';
                      const scopeKey =
                        notifPolicyTab === 'jabatan'
                          ? activeJabatanId
                          : selectedPolicyProkerRole;
                      const filteredEvents = catalog.filter(
                        (ev) => ev.scopeType === scopeType
                      );

                      async function handleTogglePolicy(
                        ev: NotificationEventCatalogItem,
                        field: 'in_app_enabled' | 'push_enabled',
                        nextValue: boolean
                      ) {
                        if (!scopeKey) return;
                        const existing = allPolicies.find(
                          (p) =>
                            p.scope_type === scopeType &&
                            p.scope_key === scopeKey &&
                            p.event_key === ev.key
                        );
                        const curInApp =
                          existing?.in_app_enabled ?? ev.defaultInApp;
                        const curPush = existing?.push_enabled ?? ev.defaultPush;

                        setSavingNotifPolicyKey(`${scopeKey}:${ev.key}:${field}`);
                        setFeedback(null);
                        try {
                          const res = await fetch(
                            '/api/settings/notifications/policies',
                            {
                              method: 'PUT',
                              credentials: 'include',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({
                                policies: [
                                  {
                                    scope_type: scopeType,
                                    scope_key: scopeKey,
                                    event_key: ev.key,
                                    in_app_enabled:
                                      field === 'in_app_enabled'
                                        ? nextValue
                                        : curInApp,
                                    push_enabled:
                                      field === 'push_enabled'
                                        ? nextValue
                                        : curPush,
                                  },
                                ],
                              }),
                            }
                          );
                          const data = (await res.json().catch(() => null)) as {
                            message?: string;
                          } | null;
                          if (!res.ok) {
                            setFeedback({
                              type: 'error',
                              text:
                                data?.message ??
                                'Gagal memperbarui policy notifikasi',
                            });
                            return;
                          }
                          await refreshNotifPolicies();
                        } finally {
                          setSavingNotifPolicyKey(null);
                        }
                      }

                      return (
                        <div className="space-y-3">
                          {notifPolicyTab === 'jabatan' ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <label
                                htmlFor="notif-policy-jabatan-select"
                                className="text-[12px] font-semibold text-[#374151]"
                              >
                                Pilih Jabatan:
                              </label>
                              <select
                                id="notif-policy-jabatan-select"
                                value={activeJabatanId}
                                onChange={(e) =>
                                  setSelectedPolicyJabatanId(e.target.value)
                                }
                                className="h-9 rounded-lg border border-[#D1D5DB] bg-white px-3 text-[12px] font-medium text-[#111827]"
                              >
                                {positions.map((pos) => (
                                  <option key={pos.id} value={pos.id}>
                                    {pos.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2">
                              <label
                                htmlFor="notif-policy-proker-select"
                                className="text-[12px] font-semibold text-[#374151]"
                              >
                                Pilih Role Proker:
                              </label>
                              <select
                                id="notif-policy-proker-select"
                                value={selectedPolicyProkerRole}
                                onChange={(e) =>
                                  setSelectedPolicyProkerRole(
                                    e.target.value as ProkerRole
                                  )
                                }
                                className="h-9 rounded-lg border border-[#D1D5DB] bg-white px-3 text-[12px] font-medium text-[#111827]"
                              >
                                {(
                                  Object.keys(PROKER_ROLE_LABELS) as ProkerRole[]
                                ).map((roleKey) => (
                                  <option key={roleKey} value={roleKey}>
                                    {PROKER_ROLE_LABELS[roleKey]}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}

                          <div className="divide-y divide-[#EAECF0] rounded-lg border border-[#EAECF0]">
                            {filteredEvents.map((ev) => {
                              const existing = allPolicies.find(
                                (p) =>
                                  p.scope_type === scopeType &&
                                  p.scope_key === scopeKey &&
                                  p.event_key === ev.key
                              );
                              const inAppChecked =
                                existing?.in_app_enabled ?? ev.defaultInApp;
                              const pushChecked =
                                existing?.push_enabled ?? ev.defaultPush;

                              return (
                                <div
                                  key={ev.key}
                                  className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5"
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2">
                                      <span className="rounded bg-[#F3F4F6] px-1.5 py-0.5 text-[10px] font-semibold text-[#4B5563]">
                                        {ev.code}
                                      </span>
                                      <span className="text-[13px] font-semibold text-[#111827]">
                                        {ev.label}
                                      </span>
                                    </div>
                                    <p className="mt-0.5 text-[11px] text-[#6B7280]">
                                      {ev.description}
                                    </p>
                                  </div>

                                  <div className="flex shrink-0 items-center gap-4">
                                    <label className="flex items-center gap-1.5 text-[12px] font-medium text-[#374151]">
                                      <input
                                        type="checkbox"
                                        checked={inAppChecked}
                                        disabled={
                                          savingNotifPolicyKey ===
                                          `${scopeKey}:${ev.key}:in_app_enabled`
                                        }
                                        onChange={(e) =>
                                          void handleTogglePolicy(
                                            ev,
                                            'in_app_enabled',
                                            e.target.checked
                                          )
                                        }
                                        className="h-4 w-4 rounded border-[#D1D5DB] text-[#2563EB]"
                                      />
                                      <span>In-App</span>
                                    </label>
                                    <label className="flex items-center gap-1.5 text-[12px] font-medium text-[#374151]">
                                      <input
                                        type="checkbox"
                                        checked={pushChecked}
                                        disabled={
                                          savingNotifPolicyKey ===
                                          `${scopeKey}:${ev.key}:push_enabled`
                                        }
                                        onChange={(e) =>
                                          void handleTogglePolicy(
                                            ev,
                                            'push_enabled',
                                            e.target.checked
                                          )
                                        }
                                        className="h-4 w-4 rounded border-[#D1D5DB] text-[#2563EB]"
                                      />
                                      <span>Web Push</span>
                                    </label>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {/* 15AD Modal Tambah / Edit Jabatan */}
      <SoftModal
        open={jabatanModalOpen}
        title={editingJabatan ? 'Edit Jabatan' : 'Tambah Jabatan Baru'}
        subtitle="Master Jabatan Kepengurusan Lab"
        icon={<Briefcase className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="blue"
        onClose={() => setJabatanModalOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setJabatanModalOpen(false)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={jabatanSubmitting}
              onClick={() => void handleSaveJabatan()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
            >
              {jabatanSubmitting ? 'Menyimpan...' : 'Simpan Jabatan'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="jabatan-name-input"
              className="text-[13px] font-medium text-[#111827]"
            >
              Nama Jabatan *
            </label>
            <input
              id="jabatan-name-input"
              type="text"
              value={jabatanName}
              onChange={(e) => setJabatanName(e.target.value)}
              placeholder="Contoh: Koordinator Praktikum"
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="jabatan-category-select"
              className="text-[13px] font-medium text-[#111827]"
            >
              Kategori Jabatan *
            </label>
            <select
              id="jabatan-category-select"
              value={jabatanCategory}
              onChange={(e) =>
                setJabatanCategory(e.target.value as JabatanCategory)
              }
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px] text-[#111827]"
            >
              <option value="INTI">Inti (Tanpa Divisi)</option>
              <option value="KEPALA_DIVISI">
                Kepala Divisi (Wajib Pilih Divisi)
              </option>
              <option value="STAFF_DIVISI">
                Staff Divisi (Wajib Pilih Divisi)
              </option>
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="jabatan-desc-input"
              className="text-[13px] font-medium text-[#111827]"
            >
              Deskripsi Singkat
            </label>
            <textarea
              id="jabatan-desc-input"
              rows={3}
              value={jabatanDesc}
              onChange={(e) => setJabatanDesc(e.target.value)}
              placeholder="Deskripsi tanggung jawab jabatan..."
              className="w-full rounded-[10px] border border-[#D1D5DB] bg-white p-3 text-[13px] text-[#111827]"
            />
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-[10px] border border-[#E5E7EB] bg-[#F8F9FA] px-3 py-2.5">
            <input
              type="checkbox"
              checked={jabatanExcludeFromCount}
              onChange={(e) => setJabatanExcludeFromCount(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-[#D1D5DB] text-[#1E242B] focus:ring-[#2563EB]"
            />
            <span className="text-[12.5px] leading-snug text-[#374151]">
              <span className="block font-semibold text-[#111827]">
                Label Admin (Kecualikan dari Total Asisten)
              </span>
              <span className="text-[11.5px] text-[#6B7280]">
                Akun dengan jabatan ini tidak masuk hitungan total asisten &amp; mengikuti aturan Hide Admin.
              </span>
            </span>
          </label>
        </div>
      </SoftModal>

      {/* 15AE Modal Konfirmasi Hapus Jabatan */}
      <SoftModal
        open={Boolean(deletingJabatan)}
        title="Yakin hapus jabatan ini?"
        subtitle={deletingJabatan?.name}
        icon={<Trash2 className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="red"
        onClose={() => setDeletingJabatan(null)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeletingJabatan(null)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={deleteSubmitting}
              onClick={() => void handleConfirmDeleteJabatan()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#DC2626] px-4 text-[13px] font-semibold text-white hover:bg-[#B91C1C]"
            >
              {deleteSubmitting ? 'Menghapus...' : 'Hapus Jabatan'}
            </button>
          </>
        }
      >
        <p className="text-[13px] leading-relaxed text-[#4B5563]">
          Jabatan{' '}
          <span className="font-semibold text-[#111827]">
            {deletingJabatan?.name}
          </span>{' '}
          akan dihapus permanen. Jabatan yang masih terhubung dengan asisten
          aktif tidak dapat dihapus sebelum asisten dipindahkan.
        </p>
      </SoftModal>

      {/* Modal Tambah / Edit Divisi */}
      <SoftModal
        open={divisionModalOpen}
        title={editingDivision ? 'Edit Divisi' : 'Tambah Divisi Baru'}
        subtitle="Master Divisi Kepengurusan Lab"
        icon={<Layers className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="blue"
        onClose={() => setDivisionModalOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setDivisionModalOpen(false)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={divisionSubmitting}
              onClick={() => void handleSaveDivision()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
            >
              {divisionSubmitting ? 'Menyimpan...' : 'Simpan Divisi'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="division-name-input"
              className="text-[13px] font-medium text-[#111827]"
            >
              Nama Divisi *
            </label>
            <input
              id="division-name-input"
              type="text"
              value={divisionName}
              onChange={(e) => setDivisionName(e.target.value)}
              placeholder="Contoh: Divisi Humas & Kemitraan"
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="division-desc-input"
              className="text-[13px] font-medium text-[#111827]"
            >
              Deskripsi Singkat
            </label>
            <textarea
              id="division-desc-input"
              rows={3}
              value={divisionDesc}
              onChange={(e) => setDivisionDesc(e.target.value)}
              placeholder="Deskripsi ruang lingkup divisi..."
              className="w-full rounded-[10px] border border-[#D1D5DB] bg-white p-3 text-[13px] text-[#111827]"
            />
          </div>
        </div>
      </SoftModal>

      {/* Modal Konfirmasi Hapus Divisi */}
      <SoftModal
        open={Boolean(deletingDivision)}
        title="Yakin hapus divisi ini?"
        subtitle={deletingDivision?.name}
        icon={<Trash2 className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="red"
        onClose={() => setDeletingDivision(null)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeletingDivision(null)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={deleteDivisionSubmitting}
              onClick={() => void handleConfirmDeleteDivision()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#DC2626] px-4 text-[13px] font-semibold text-white hover:bg-[#B91C1C]"
            >
              {deleteDivisionSubmitting ? 'Menghapus...' : 'Hapus Divisi'}
            </button>
          </>
        }
      >
        <p className="text-[13px] leading-relaxed text-[#4B5563]">
          Divisi{' '}
          <span className="font-semibold text-[#111827]">
            {deletingDivision?.name}
          </span>{' '}
          akan dihapus permanen. Divisi yang masih terhubung dengan asisten
          aktif tidak dapat dihapus sebelum asisten dipindahkan.
        </p>
      </SoftModal>

      {/* Modal Tambah / Edit Kategori Agenda Kalender Lab */}
      <SoftModal
        open={calCategoryModalOpen}
        title={
          editingCalCategory
            ? 'Edit Kategori Agenda'
            : 'Tambah Kategori Agenda'
        }
        subtitle="Master Kategori Kalender Lab"
        icon={<Tag className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="blue"
        onClose={() => setCalCategoryModalOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setCalCategoryModalOpen(false)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={calCategorySubmitting}
              onClick={() => void handleSaveCalCategory()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
            >
              {calCategorySubmitting ? 'Menyimpan...' : 'Simpan Kategori'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="cal-category-name-input"
              className="text-[13px] font-medium text-[#111827]"
            >
              Nama Kategori *
            </label>
            <input
              id="cal-category-name-input"
              type="text"
              value={calCategoryName}
              onChange={(e) => setCalCategoryName(e.target.value)}
              placeholder="Contoh: Rapat BPH / Praktikum"
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
            />
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-[13px] font-medium text-[#111827]">
              Warna Chip Kalender *
            </span>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {CALENDAR_CATEGORY_COLOR_OPTIONS.map((opt) => {
                const selected = calCategoryColor === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setCalCategoryColor(opt.value)}
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-[12px] font-semibold transition-all ${
                      selected
                        ? 'border-[#111827] bg-[#F8F9FA] ring-1 ring-[#111827]'
                        : 'border-[#E5E7EB] bg-white hover:border-[#D1D5DB]'
                    }`}
                  >
                    <span
                      className="h-3 w-3 shrink-0 rounded-full"
                      style={{ backgroundColor: opt.dotColor }}
                    />
                    <span className="truncate text-[#111827]">
                      {opt.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-lg border border-[#E5E7EB] bg-[#F8F9FA] px-3 py-2.5">
            <div className="mb-1.5 text-[11px] font-medium text-[#6B7280]">
              Pratinjau Tampilan di Kalender Lab
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-[11px] font-semibold ${
                getCalendarCategoryColorStyle(calCategoryColor).badgeClass
              }`}
            >
              {calCategoryName.trim() || 'Nama Kategori Agenda'}
            </span>
          </div>
        </div>
      </SoftModal>

      {/* Modal Konfirmasi Hapus Kategori Agenda Kalender Lab */}
      <SoftModal
        open={Boolean(deletingCalCategory)}
        title="Yakin hapus kategori ini?"
        subtitle={deletingCalCategory?.name}
        icon={<Trash2 className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="red"
        onClose={() => setDeletingCalCategory(null)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeletingCalCategory(null)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={deleteCalCategorySubmitting}
              onClick={() => void handleConfirmDeleteCalCategory()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#DC2626] px-4 text-[13px] font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-50"
            >
              {deleteCalCategorySubmitting ? 'Menghapus...' : 'Hapus Kategori'}
            </button>
          </>
        }
      >
        <p className="text-[13px] leading-relaxed text-[#4B5563]">
          Kategori{' '}
          <span className="font-semibold text-[#111827]">
            {deletingCalCategory?.name}
          </span>{' '}
          akan dihapus dari daftar pilihan Settings dan form Tambah Agenda.
          Agenda lama di Kalender Lab yang sudah memakai kategori ini tetap
          aman dan mempertahankan label kategorinya.
        </p>
      </SoftModal>

      {/* Modal Konfigurasi Google Calendar */}
      <SoftModal
        open={calConfigModalOpen}
        title="Ganti Akun Calendar Lab"
        subtitle="Konfigurasi Google Calendar API (Dinamis Per Periode)"
        icon={<Calendar className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="blue"
        onClose={() => setCalConfigModalOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setCalConfigModalOpen(false)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={calSaving}
              onClick={() => void handleSaveCalendarConfig()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827]"
            >
              {calSaving ? 'Menyimpan...' : 'Simpan Konfigurasi'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="cal-cfg-email"
              className="text-[13px] font-medium text-[#111827]"
            >
              Email Akun Google Calendar *
            </label>
            <input
              id="cal-cfg-email"
              type="email"
              value={calEmailInput}
              onChange={(e) => setCalEmailInput(e.target.value)}
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px]"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="cal-cfg-id"
              className="text-[13px] font-medium text-[#111827]"
            >
              Calendar ID *
            </label>
            <input
              id="cal-cfg-id"
              type="text"
              value={calIdInput}
              onChange={(e) => setCalIdInput(e.target.value)}
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px]"
            />
          </div>
        </div>
      </SoftModal>

      {/* 15AF Modal Konfirmasi Paksa Revoke Token MCP */}
      <SoftModal
        open={Boolean(revokingMcpToken)}
        title="Yakin revoke token MCP ini?"
        icon={<Trash2 className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="red"
        onClose={() => setRevokingMcpToken(null)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setRevokingMcpToken(null)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={revokingMcpSubmitting}
              onClick={() => void handleAdminRevokeMcpToken()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#DC2626] px-5 text-[13px] font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-50"
            >
              {revokingMcpSubmitting ? 'Mencabut...' : 'Ya, Paksa Revoke'}
            </button>
          </>
        }
      >
        <p className="text-[13px] leading-relaxed text-[#4B5563]">
          Token <strong>{revokingMcpToken?.name}</strong> milik{' '}
          <strong>
            {revokingMcpToken?.assistant.full_name ||
              revokingMcpToken?.assistant.nim}
          </strong>{' '}
          (<code>{revokingMcpToken?.token_prefix}...</code>) akan langsung
          dinonaktifkan dan tidak bisa dipakai lagi untuk mengakses{' '}
          <code>/mcp</code>.
        </p>
      </SoftModal>
    </div>
  );
}
