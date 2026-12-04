import { z } from 'zod';

export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  db: z.enum(['connected', 'disconnected']),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const AuditLogSchema = z.object({
  id: z.string().uuid(),
  entity_type: z.string().min(1),
  entity_id: z.string().min(1),
  action: z.string().min(1),
  performed_by: z.string().min(1),
  details: z.record(z.string(), z.unknown()).nullable(),
  created_at: z.union([z.string(), z.date()]),
});

export type AuditLogDto = z.infer<typeof AuditLogSchema>;

export const CreateAuditLogInputSchema = z.object({
  entity_type: z.string().min(1),
  entity_id: z.string().min(1),
  action: z.string().min(1),
  performed_by: z.string().min(1),
  details: z.record(z.string(), z.unknown()).nullable().optional(),
});

export type CreateAuditLogInput = z.infer<typeof CreateAuditLogInputSchema>;

export const StoredMediaResultSchema = z.object({
  fileName: z.string().min(1),
  relativePath: z.string().min(1),
  publicUrl: z.string().min(1),
  mimeType: z.literal('image/webp'),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  sizeBytes: z.number().int().positive(),
});

export type StoredMediaResult = z.infer<typeof StoredMediaResultSchema>;

// ============================================================================
// M1 — RBAC, Master Jabatan, Master Asisten & Auth Contracts
// ============================================================================

export const JABATAN_RULE_KEYS = [
  'master.asisten',
  'master.asisten_admin',
  'master.jabatan',
  'proker.manager',
  'kas.asisten',
  'kas.pengajuan',
  'kalender.lab',
  'kalender.kategori',
  'kalender.qr',
  'absensi.scan',
  'absensi.lokasi',
  'draft.access',
  'berita.kelola',
  'reset_pw.acc',
  'cms.manage',
  'settings.integrasi',
  'settings.access',
  'mcp.access',
  'notifikasi.manage_self',
  'notifikasi.settings',
] as const;

export const JabatanRuleKeySchema = z.enum(JABATAN_RULE_KEYS);
export type JabatanRuleKey = z.infer<typeof JabatanRuleKeySchema>;

export const JABATAN_ACCESS_LEVELS = [
  'CRUD',
  'VIEW_ONLY',
  'HIDDEN',
  'ALLOWED',
  'DENIED',
  'ALL',
  'SCOPED',
] as const;

export const JabatanAccessLevelSchema = z.enum(JABATAN_ACCESS_LEVELS);
export type JabatanAccessLevel = z.infer<typeof JabatanAccessLevelSchema>;

export const JABATAN_RULE_ALLOWED_LEVELS: Partial<
  Record<JabatanRuleKey, readonly JabatanAccessLevel[]>
> = {
  'kalender.qr': ['ALLOWED', 'DENIED'],
  'absensi.scan': ['ALLOWED', 'HIDDEN'],
  'absensi.lokasi': ['ALLOWED', 'DENIED'],
  'draft.access': ['ALL', 'SCOPED', 'HIDDEN'],
  'notifikasi.manage_self': ['ALLOWED', 'DENIED'],
  'notifikasi.settings': ['ALLOWED', 'DENIED'],
};

export const PROKER_ROLES = [
  'PENANGGUNG_JAWAB',
  'INTI',
  'KEPALA_DIVISI',
  'STAFF_DIVISI',
] as const;

export const ProkerRoleSchema = z.enum(PROKER_ROLES);
export type ProkerRole = z.infer<typeof ProkerRoleSchema>;

export const PROKER_RULE_KEYS = [
  'proker.panitia',
  'proker.panitia.add',
  'proker.kanban.visibility',
  'proker.kanban',
  'proker.kanban.all_divisions_task',
  'proker.progress.visibility',
  'proker.progress.manage',
  'proker.calendar.visibility',
  'proker.calendar.manage',
  'proker.settings',
] as const;
export const ProkerRuleKeySchema = z.enum(PROKER_RULE_KEYS);
export type ProkerRuleKey = z.infer<typeof ProkerRuleKeySchema>;

export const PROKER_ACCESS_LEVELS = [
  'CRUD',
  'VIEW_ONLY',
  'HIDDEN',
  'ALLOWED',
  'DENIED',
  'ALL_DIVISIONS',
  'OWN_DIVISION',
  'CREATE_AND_APPROVE',
  'MANAGE_DIVISION_TASKS',
  'SUBMIT_PROGRESS',
  'MANAGE_AND_ACC',
  'MANAGE',
] as const;

export const ProkerAccessLevelSchema = z.enum(PROKER_ACCESS_LEVELS);
export type ProkerAccessLevel = z.infer<typeof ProkerAccessLevelSchema>;

export const PROKER_RULE_ALLOWED_LEVELS: Record<
  ProkerRuleKey,
  readonly ProkerAccessLevel[]
> = {
  'proker.panitia': ['CRUD', 'VIEW_ONLY', 'HIDDEN'],
  'proker.panitia.add': ['ALLOWED', 'DENIED'],
  'proker.kanban.visibility': ['ALL_DIVISIONS', 'OWN_DIVISION', 'HIDDEN'],
  'proker.kanban': [
    'CREATE_AND_APPROVE',
    'MANAGE_DIVISION_TASKS',
    'SUBMIT_PROGRESS',
    'VIEW_ONLY',
  ],
  'proker.kanban.all_divisions_task': [
    'MANAGE_AND_ACC',
    'SUBMIT_PROGRESS',
    'VIEW_ONLY',
  ],
  'proker.progress.visibility': ['ALL_DIVISIONS', 'OWN_DIVISION', 'HIDDEN'],
  'proker.progress.manage': ['MANAGE', 'VIEW_ONLY'],
  'proker.calendar.visibility': ['ALL_DIVISIONS', 'OWN_DIVISION', 'HIDDEN'],
  'proker.calendar.manage': ['MANAGE', 'VIEW_ONLY'],
  'proker.settings': ['CRUD', 'VIEW_ONLY', 'HIDDEN'],
};

export const MEETING_ROLES = ['PEMBUAT_RAPAT', 'PESERTA_RAPAT'] as const;
export const MeetingRoleSchema = z.enum(MEETING_ROLES);
export type MeetingRole = z.infer<typeof MeetingRoleSchema>;

export const MEETING_RULE_KEYS = [
  'meeting.qr_control',
  'meeting.draft_view',
  'meeting.attendance_override',
  'meeting.export',
] as const;
export const MeetingRuleKeySchema = z.enum(MEETING_RULE_KEYS);
export type MeetingRuleKey = z.infer<typeof MeetingRuleKeySchema>;

export const MEETING_ACCESS_LEVELS = [
  'ALLOWED',
  'DENIED',
  'FULL',
  'SELF_ONLY',
] as const;
export const MeetingAccessLevelSchema = z.enum(MEETING_ACCESS_LEVELS);
export type MeetingAccessLevel = z.infer<typeof MeetingAccessLevelSchema>;

export const MEETING_RULE_ALLOWED_LEVELS: Record<
  MeetingRuleKey,
  readonly MeetingAccessLevel[]
> = {
  'meeting.qr_control': ['ALLOWED', 'DENIED'],
  'meeting.draft_view': ['FULL', 'SELF_ONLY', 'DENIED'],
  'meeting.attendance_override': ['ALLOWED', 'DENIED'],
  'meeting.export': ['ALLOWED', 'DENIED'],
};

export const JABATAN_CATEGORIES = [
  'INTI',
  'KEPALA_DIVISI',
  'STAFF_DIVISI',
] as const;

export const JabatanCategorySchema = z.enum(JABATAN_CATEGORIES);
export type JabatanCategory = z.infer<typeof JabatanCategorySchema>;

export const ASSISTANT_STATUSES = ['Aktif', 'Non-Aktif', 'Alumni'] as const;
export const AssistantStatusSchema = z.enum(ASSISTANT_STATUSES);
export type AssistantStatus = z.infer<typeof AssistantStatusSchema>;

export const PASSWORD_RESET_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export const PasswordResetStatusSchema = z.enum(PASSWORD_RESET_STATUSES);
export type PasswordResetStatus = z.infer<typeof PasswordResetStatusSchema>;

// Auth DTOs
export const LoginInputSchema = z.object({
  nim: z.string().trim().min(4, 'NIM wajib diisi'),
  password: z.string().min(1, 'Password wajib diisi'),
});
export type LoginInput = z.infer<typeof LoginInputSchema>;

export const ForgotPasswordInputSchema = z.object({
  nim: z.string().trim().min(4, 'NIM wajib terdeteksi'),
  reason: z.string().trim().min(5, 'Alasan reset password minimal 5 karakter'),
});
export type ForgotPasswordInput = z.infer<typeof ForgotPasswordInputSchema>;

export const AssistantCodeSchema = z
  .string({ required_error: 'Kode asisten wajib diisi' })
  .refine((val) => !/\s/.test(val), 'Kode asisten tidak boleh mengandung spasi')
  .refine((val) => val.length === 3, 'Kode asisten harus tepat 3 karakter')
  .transform((val) => val.toUpperCase());

export const CompleteOnboardingInputSchema = z
  .object({
    full_name: z.string().trim().min(2, 'Nama lengkap wajib diisi'),
    nickname: z.string().trim().min(2, 'Nama panggilan wajib diisi'),
    assistant_code: AssistantCodeSchema,
    prodi: z.string().trim().min(2, 'Program studi wajib diisi'),
    angkatan: z.string().trim().min(4, 'Angkatan wajib diisi'),
    birth_date: z.string().trim().min(4, 'Tanggal lahir wajib diisi'),
    whatsapp_number: z.string().trim().min(8, 'Nomor WA aktif wajib diisi'),
    instagram: z.string().trim().min(2, 'Instagram aktif wajib diisi'),
    new_password: z.string().min(6, 'Password baru minimal 6 karakter'),
    confirm_password: z.string().min(6, 'Konfirmasi password wajib diisi'),
  })
  .refine((data) => data.new_password === data.confirm_password, {
    message: 'Konfirmasi password tidak cocok',
    path: ['confirm_password'],
  });
export type CompleteOnboardingInput = z.infer<typeof CompleteOnboardingInputSchema>;

export const CompletePasswordResetInputSchema = z
  .object({
    new_password: z.string().min(6, 'Password baru minimal 6 karakter'),
    confirm_password: z.string().min(6, 'Konfirmasi password wajib diisi'),
  })
  .refine((data) => data.new_password === data.confirm_password, {
    message: 'Konfirmasi password tidak cocok',
    path: ['confirm_password'],
  });
export type CompletePasswordResetInput = z.infer<
  typeof CompletePasswordResetInputSchema
>;

// Master Jabatan, Master Divisi & RBAC DTOs
export const CreateJabatanInputSchema = z.object({
  name: z.string().trim().min(2, 'Nama jabatan wajib diisi'),
  description: z.string().trim().optional().nullable(),
  category: JabatanCategorySchema.default('INTI'),
  exclude_from_count: z.boolean().optional(),
});
export type CreateJabatanInput = z.infer<typeof CreateJabatanInputSchema>;

export const UpdateJabatanInputSchema = z.object({
  name: z.string().trim().min(2, 'Nama jabatan wajib diisi'),
  description: z.string().trim().optional().nullable(),
  category: JabatanCategorySchema.optional(),
  exclude_from_count: z.boolean().optional(),
});
export type UpdateJabatanInput = z.infer<typeof UpdateJabatanInputSchema>;

export const ReorderItemsInputSchema = z.object({
  ordered_ids: z
    .array(z.string().uuid('ID tidak valid'))
    .min(1, 'Daftar urutan tidak boleh kosong'),
});
export type ReorderItemsInput = z.infer<typeof ReorderItemsInputSchema>;

export const CreateDivisionInputSchema = z.object({
  name: z.string().trim().min(2, 'Nama divisi wajib diisi'),
  description: z.string().trim().optional().nullable(),
});
export type CreateDivisionInput = z.infer<typeof CreateDivisionInputSchema>;

export const UpdateDivisionInputSchema = z.object({
  name: z.string().trim().min(2, 'Nama divisi wajib diisi'),
  description: z.string().trim().optional().nullable(),
});
export type UpdateDivisionInput = z.infer<typeof UpdateDivisionInputSchema>;

export const UpdateJabatanPermissionInputSchema = z.object({
  jabatan_id: z.string().uuid(),
  rule_key: JabatanRuleKeySchema,
  access_level: JabatanAccessLevelSchema,
});
export type UpdateJabatanPermissionInput = z.infer<
  typeof UpdateJabatanPermissionInputSchema
>;

export const UpdateProkerRolePermissionInputSchema = z.object({
  proker_role: ProkerRoleSchema,
  rule_key: ProkerRuleKeySchema,
  access_level: ProkerAccessLevelSchema,
});
export type UpdateProkerRolePermissionInput = z.infer<
  typeof UpdateProkerRolePermissionInputSchema
>;

export const UpdateMeetingRolePermissionInputSchema = z.object({
  meeting_role: MeetingRoleSchema,
  rule_key: MeetingRuleKeySchema,
  access_level: MeetingAccessLevelSchema,
});
export type UpdateMeetingRolePermissionInput = z.infer<
  typeof UpdateMeetingRolePermissionInputSchema
>;

// Safe URL / Upload Path Validator (rejects javascript:, data:, vbscript:, path traversal)
export function isSafeUrlOrUploadPath(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i);
    if (code <= 31 || code === 127) return false;
  }
  if (trimmed.startsWith('/uploads/')) {
    return !trimmed.includes('..') && !trimmed.includes('\\') && !/\s/.test(trimmed);
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const SafeUrlOrUploadSchema = z
  .string()
  .trim()
  .refine(
    isSafeUrlOrUploadPath,
    'URL harus berupa path /uploads/... atau tautan http(s) yang valid'
  );

// Master Asisten DTOs
export const BulkImportNimInputSchema = z.object({
  nims: z
    .array(z.string().trim().min(4))
    .min(1, 'Daftar NIM tidak boleh kosong')
    .max(100, 'Maksimal 100 NIM per batch import'),
  jabatan_id: z.string().uuid('Jabatan default wajib dipilih'),
  division_id: z.string().uuid('Divisi tidak valid').optional().nullable(),
});
export type BulkImportNimInput = z.infer<typeof BulkImportNimInputSchema>;

export const UpdateAssistantManagementInputSchema = z.object({
  jabatan_id: z.string().uuid('Jabatan wajib dipilih'),
  division_id: z.string().uuid('Divisi tidak valid').optional().nullable(),
  status: AssistantStatusSchema,
});
export type UpdateAssistantManagementInput = z.infer<
  typeof UpdateAssistantManagementInputSchema
>;

// Profil Saya DTOs
export const UpdateMyProfileBiodataInputSchema = z.object({
  full_name: z.string().trim().min(2, 'Nama lengkap wajib diisi'),
  nickname: z.string().trim().min(2, 'Nama panggilan wajib diisi'),
  birth_date: z.string().trim().min(4, 'Tanggal lahir wajib diisi'),
  prodi: z.string().trim().min(2, 'Program studi wajib diisi'),
  angkatan: z.string().trim().min(4, 'Angkatan wajib diisi'),
  whatsapp_number: z.string().trim().min(8, 'Nomor WA aktif wajib diisi'),
  instagram: z.string().trim().min(2, 'Instagram aktif wajib diisi'),
  avatar_url: SafeUrlOrUploadSchema.optional().nullable(),
});
export type UpdateMyProfileBiodataInput = z.infer<
  typeof UpdateMyProfileBiodataInputSchema
>;

export const UpdateMyPasswordInputSchema = z
  .object({
    current_password: z.string().min(1, 'Password lama wajib diisi'),
    new_password: z.string().min(6, 'Password baru minimal 6 karakter'),
    confirm_password: z.string().min(6, 'Konfirmasi password wajib diisi'),
  })
  .refine((data) => data.new_password === data.confirm_password, {
    message: 'Konfirmasi password tidak cocok',
    path: ['confirm_password'],
  });
export type UpdateMyPasswordInput = z.infer<typeof UpdateMyPasswordInputSchema>;

// Reset Password Review DTOs
export const RejectPasswordResetInputSchema = z.object({
  rejection_note: z.string().trim().min(3, 'Catatan penolakan wajib diisi'),
});
export type RejectPasswordResetInput = z.infer<typeof RejectPasswordResetInputSchema>;

// ============================================================================
// M2 — Keuangan, Kas Asisten & Approval Workflow Contracts
// ============================================================================

export const FINANCE_TYPES = ['IN', 'OUT'] as const;
export const FinanceTypeSchema = z.enum(FINANCE_TYPES);
export type FinanceType = z.infer<typeof FinanceTypeSchema>;

export const FINANCE_CATEGORIES = [
  'Kas Asisten',
  'Pemasukan',
  'Pengeluaran Lab',
  'Pengeluaran Proker',
] as const;
export const FinanceCategorySchema = z.enum(FINANCE_CATEGORIES);
export type FinanceCategory = z.infer<typeof FinanceCategorySchema>;

export const FINANCE_STATUSES = ['Pending', 'Approved', 'Rejected'] as const;
export const FinanceStatusSchema = z.enum(FINANCE_STATUSES);
export type FinanceStatus = z.infer<typeof FinanceStatusSchema>;

export const TransactionDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal transaksi wajib YYYY-MM-DD')
  .refine((val) => {
    const parsed = new Date(`${val}T00:00:00Z`);
    return (
      !Number.isNaN(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === val
    );
  }, 'Tanggal transaksi tidak valid');

export const CreateFinanceRequestInputSchema = z.object({
  type: FinanceTypeSchema.optional(),
  category: FinanceCategorySchema,
  proker_id: z.string().uuid().optional().nullable(),
  source_or_target: z.string().trim().min(3, 'Judul pengajuan minimal 3 karakter'),
  amount: z
    .number()
    .int()
    .positive('Nominal harus lebih dari 0')
    .max(1_000_000_000, 'Nominal melebihi batas maksimal'),
  transaction_date: TransactionDateSchema.optional(),
  description: z.string().trim().optional().nullable(),
  proof_url: SafeUrlOrUploadSchema.optional().nullable(),
});
export type CreateFinanceRequestInput = z.infer<
  typeof CreateFinanceRequestInputSchema
>;

export const CreateDirectCashTransactionInputSchema = z.object({
  type: FinanceTypeSchema,
  category: FinanceCategorySchema,
  proker_id: z.string().uuid().optional().nullable(),
  source_or_target: z.string().trim().min(3, 'Judul transaksi minimal 3 karakter'),
  amount: z
    .number()
    .int()
    .positive('Nominal harus lebih dari 0')
    .max(1_000_000_000, 'Nominal melebihi batas maksimal'),
  transaction_date: TransactionDateSchema.optional(),
  description: z.string().trim().optional().nullable(),
  proof_url: SafeUrlOrUploadSchema.optional().nullable(),
  status: z.enum(['Pending', 'Approved']).optional(),
});
export type CreateDirectCashTransactionInput = z.infer<
  typeof CreateDirectCashTransactionInputSchema
>;

export const RejectFinanceTransactionInputSchema = z.object({
  rejection_note: z
    .string()
    .trim()
    .min(3, 'Catatan penolakan transaksi wajib diisi'),
});
export type RejectFinanceTransactionInput = z.infer<
  typeof RejectFinanceTransactionInputSchema
>;

export const DuesPeriodKeySchema = z
  .string()
  .trim()
  .regex(/^\d{4}\/\d{4}$/, 'Format periode wajib YYYY/YYYY');

export const DuesMonthKeySchema = z
  .string()
  .trim()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Format bulan wajib YYYY-MM');

export const ToggleAssistantDuesInputSchema = z.object({
  assistant_id: z.string().uuid('assistant_id tidak valid'),
  period_key: DuesPeriodKeySchema.optional(),
  month_key: DuesMonthKeySchema,
  is_paid: z.boolean(),
});
export type ToggleAssistantDuesInput = z.infer<
  typeof ToggleAssistantDuesInputSchema
>;

export const BulkUpdateAssistantDuesInputSchema = z.object({
  period_key: DuesPeriodKeySchema.optional(),
  updates: z
    .array(
      z.object({
        assistant_id: z.string().uuid('assistant_id tidak valid'),
        month_key: DuesMonthKeySchema,
        is_paid: z.boolean(),
      })
    )
    .min(1, 'Minimal 1 item pembaruan iuran')
    .max(400, 'Maksimal 400 item pembaruan iuran per batch'),
});
export type BulkUpdateAssistantDuesInput = z.infer<
  typeof BulkUpdateAssistantDuesInputSchema
>;

export const UpdateDuesPeriodInputSchema = z.object({
  period_key: DuesPeriodKeySchema,
  label: z.string().trim().min(3).max(120).optional(),
  start_month: DuesMonthKeySchema.optional(),
  months_count: z.number().int().min(1).max(24).optional(),
  monthly_amount: z.number().int().positive().optional(),
  is_active: z.boolean().optional(),
});
export type UpdateDuesPeriodInput = z.infer<
  typeof UpdateDuesPeriodInputSchema
>;

// ============================================================================
// M3 — Proker & Jobdesk Management (Jira-Style) Contracts
// ============================================================================

export const PROKER_STATUSES = [
  'PERLU_DILENGKAPI',
  'BERJALAN',
  'PAUSED',
  'SELESAI',
  'DIBATALKAN',
] as const;
export const ProkerStatusSchema = z.enum(PROKER_STATUSES);
export type ProkerStatus = z.infer<typeof ProkerStatusSchema>;

export const PROKER_MEMBER_ROLES = [
  'Penanggung Jawab',
  'Inti',
  'Kepala Divisi',
  'Staff Divisi',
] as const;
export const ProkerMemberRoleSchema = z.enum(PROKER_MEMBER_ROLES);
export type ProkerMemberRole = z.infer<typeof ProkerMemberRoleSchema>;

export const PROKER_TASK_STATUSES = ['Pending', 'On Progress', 'Done'] as const;
export const ProkerTaskStatusSchema = z.enum(PROKER_TASK_STATUSES);
export type ProkerTaskStatus = z.infer<typeof ProkerTaskStatusSchema>;

// 15Q: Manager provides Proker slot & appoints Ketua Pelaksana
export const CreateProkerSlotInputSchema = z.object({
  name: z.string().trim().min(3, 'Nama proker minimal 3 karakter'),
  lead_assistant_id: z.string().uuid('Ketua Pelaksana wajib dipilih'),
});
export type CreateProkerSlotInput = z.infer<typeof CreateProkerSlotInputSchema>;

// 15P: Division with badge color
export const ProkerDivisionInputSchema = z.object({
  name: z.string().trim().min(2, 'Nama divisi minimal 2 karakter'),
  color: z.string().trim().min(4, 'Warna badge divisi wajib dipilih'),
});
export type ProkerDivisionInput = z.infer<typeof ProkerDivisionInputSchema>;

// 15C-A / 15C-B: Ketua Pelaksana completes Proker setup (Details + Divisions + Member Assistant IDs)
export const SetupProkerInputSchema = z.object({
  name: z.string().trim().min(3, 'Nama proker minimal 3 karakter'),
  description: z.string().trim().optional().nullable(),
  cover_image_url: SafeUrlOrUploadSchema.optional().nullable(),
  start_date: z.string().trim().min(4, 'Tanggal mulai wajib diisi'),
  end_date: z.string().trim().min(4, 'Tanggal selesai wajib diisi'),
  divisions: z
    .array(ProkerDivisionInputSchema)
    .min(1, 'Minimal 1 divisi proker wajib dibuat'),
  member_assistant_ids: z.array(z.string().uuid()).default([]),
});
export type SetupProkerInput = z.infer<typeof SetupProkerInputSchema>;

// 10C / 15M: Add or update committee member Role Proker & Division
export const UpsertProkerMemberInputSchema = z
  .object({
    assistant_id: z.string().uuid('Asisten wajib dipilih'),
    proker_role: ProkerMemberRoleSchema.nullable(),
    proker_division_id: z.string().uuid().nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (
      (data.proker_role === 'Kepala Divisi' ||
        data.proker_role === 'Staff Divisi') &&
      !data.proker_division_id
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Kepala Divisi dan Staff Divisi wajib memilih Divisi Proker',
        path: ['proker_division_id'],
      });
    }
  });
export type UpsertProkerMemberInput = z.infer<
  typeof UpsertProkerMemberInputSchema
>;

export const ALL_DIVISIONS_SENTINEL = 'ALL_DIVISIONS' as const;

// 15K: Create Kanban Task (assigned to Division or built-in "Semua Divisi", never to Role)
export const CreateProkerTaskInputSchema = z
  .object({
    title: z.string().trim().min(2, 'Nama tugas minimal 2 karakter'),
    target_division_id: z
      .union([
        z.string().uuid('Divisi tujuan tugas wajib dipilih'),
        z.literal(ALL_DIVISIONS_SENTINEL),
      ])
      .nullable()
      .optional(),
    is_all_divisions: z.boolean().optional().default(false),
    description: z.string().trim().optional().nullable(),
    image_urls: z.array(SafeUrlOrUploadSchema).optional().default([]),
    external_links: z.array(SafeUrlOrUploadSchema).optional().default([]),
    due_date: z.string().trim().optional().nullable(),
    status: ProkerTaskStatusSchema.optional().default('Pending'),
  })
  .superRefine((data, ctx) => {
    const wantsAll =
      data.is_all_divisions === true ||
      data.target_division_id === ALL_DIVISIONS_SENTINEL;
    if (!wantsAll && !data.target_division_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Divisi tujuan tugas wajib dipilih',
        path: ['target_division_id'],
      });
    }
  });
export type CreateProkerTaskInput = z.infer<typeof CreateProkerTaskInputSchema>;

export const UpdateTaskDueDateInputSchema = z.object({
  due_date: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tenggat wajib YYYY-MM-DD')
    .nullable(),
});
export type UpdateTaskDueDateInput = z.infer<
  typeof UpdateTaskDueDateInputSchema
>;

// Direct Task status change (for Penanggung Jawab / Inti / Kepala Divisi)
export const DirectUpdateTaskStatusInputSchema = z.object({
  status: ProkerTaskStatusSchema,
});
export type DirectUpdateTaskStatusInput = z.infer<
  typeof DirectUpdateTaskStatusInputSchema
>;

// 15B-A / 15B-B: Submit Task Progress Request (for Staff Divisi / non-direct users)
export const SubmitTaskProgressInputSchema = z.object({
  target_status: ProkerTaskStatusSchema,
  progress_description: z
    .string()
    .trim()
    .min(3, 'Deskripsi progres wajib diisi minimal 3 karakter'),
  image_urls: z.array(SafeUrlOrUploadSchema).optional().default([]),
  external_links: z.array(SafeUrlOrUploadSchema).optional().default([]),
});
export type SubmitTaskProgressInput = z.infer<
  typeof SubmitTaskProgressInputSchema
>;

// 10F-A / 10F-B: Proker Settings update (Info & Status)
export const UpdateProkerInfoInputSchema = z.object({
  name: z.string().trim().min(3, 'Nama proker minimal 3 karakter'),
  description: z.string().trim().optional().nullable(),
  cover_image_url: SafeUrlOrUploadSchema.optional().nullable(),
  start_date: z.string().trim().optional().nullable(),
  end_date: z.string().trim().optional().nullable(),
});
export type UpdateProkerInfoInput = z.infer<typeof UpdateProkerInfoInputSchema>;

export const UpdateProkerStatusInputSchema = z.object({
  status: z.enum(['BERJALAN', 'PAUSED', 'SELESAI', 'DIBATALKAN']),
});
export type UpdateProkerStatusInput = z.infer<
  typeof UpdateProkerStatusInputSchema
>;

// ============================================================================
// M4 — Google Calendar, Berita & Profile CMS Contracts
// ============================================================================

export const CALENDAR_CATEGORY_COLORS = [
  'blue',
  'amber',
  'green',
  'purple',
  'red',
  'teal',
  'pink',
  'slate',
] as const;
export const CalendarCategoryColorSchema = z.enum(CALENDAR_CATEGORY_COLORS);
export type CalendarCategoryColor = z.infer<typeof CalendarCategoryColorSchema>;

export const CalendarCategorySchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  color: CalendarCategoryColorSchema,
  sort_order: z.number().int(),
});
export type CalendarCategoryDto = z.infer<typeof CalendarCategorySchema>;

export const CreateCalendarCategoryInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Nama kategori minimal 2 karakter')
    .max(60, 'Nama kategori maksimal 60 karakter'),
  color: CalendarCategoryColorSchema.default('blue'),
});
export type CreateCalendarCategoryInput = z.infer<
  typeof CreateCalendarCategoryInputSchema
>;

export const UpdateCalendarCategoryInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Nama kategori minimal 2 karakter')
    .max(60, 'Nama kategori maksimal 60 karakter'),
  color: CalendarCategoryColorSchema,
});
export type UpdateCalendarCategoryInput = z.infer<
  typeof UpdateCalendarCategoryInputSchema
>;

export const ATTENDANCE_PARTICIPANT_MODES = [
  'ALL_ACTIVE',
  'PROKER_MEMBERS',
  'LAB_DIVISIONS',
  'CUSTOM_LIST',
] as const;
export const AttendanceParticipantModeSchema = z.enum(ATTENDANCE_PARTICIPANT_MODES);
export type AttendanceParticipantMode = z.infer<
  typeof AttendanceParticipantModeSchema
>;

export const ATTENDANCE_STATUSES = ['HADIR', 'TELAT', 'TIDAK_HADIR'] as const;
export const AttendanceStatusSchema = z.enum(ATTENDANCE_STATUSES);
export type AttendanceStatus = z.infer<typeof AttendanceStatusSchema>;

export const ATTENDANCE_TAGS = ['WAJIB', 'TAMBAHAN'] as const;
export const AttendanceTagSchema = z.enum(ATTENDANCE_TAGS);
export type AttendanceTag = z.infer<typeof AttendanceTagSchema>;

export const DRAFT_TYPES = ['MEETING_ATTENDANCE'] as const;
export const DraftTypeSchema = z.enum(DRAFT_TYPES);
export type DraftType = z.infer<typeof DraftTypeSchema>;

export const AttendanceLocationSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  latitude: z.number(),
  longitude: z.number(),
  radius_meters: z.number().int(),
  is_active: z.boolean(),
  sort_order: z.number().int(),
});
export type AttendanceLocationDto = z.infer<typeof AttendanceLocationSchema>;

export const CreateAttendanceLocationInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Nama lokasi minimal 2 karakter')
    .max(80, 'Nama lokasi maksimal 80 karakter'),
  latitude: z
    .number()
    .finite('Latitude harus berupa angka')
    .min(-90, 'Latitude minimal -90')
    .max(90, 'Latitude maksimal 90'),
  longitude: z
    .number()
    .finite('Longitude harus berupa angka')
    .min(-180, 'Longitude minimal -180')
    .max(180, 'Longitude maksimal 180'),
  radius_meters: z
    .number()
    .int('Radius harus bilangan bulat')
    .min(10, 'Radius minimal 10 meter')
    .max(10000, 'Radius maksimal 10.000 meter'),
  is_active: z.boolean().optional().default(true),
});
export type CreateAttendanceLocationInput = z.infer<
  typeof CreateAttendanceLocationInputSchema
>;

export const UpdateAttendanceLocationInputSchema =
  CreateAttendanceLocationInputSchema.partial().refine(
    (data) => Object.keys(data).length > 0,
    { message: 'Minimal satu field lokasi harus diubah' }
  );
export type UpdateAttendanceLocationInput = z.infer<
  typeof UpdateAttendanceLocationInputSchema
>;

const HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

export const CalendarQrAttendanceInputSchema = z.object({
  enabled: z.boolean(),
  close_time: z
    .string()
    .trim()
    .regex(HHMM_REGEX, 'Format jam tutup QR harus HH:MM (00:00 - 23:59)')
    .optional(),
  qr_expires_at: z.string().trim().optional(),
  geofence_enabled: z.boolean().default(false),
  location_id: z.string().uuid().optional().nullable(),
  participant_mode: AttendanceParticipantModeSchema.default('ALL_ACTIVE'),
  proker_ids: z.array(z.string().uuid()).optional().default([]),
  division_ids: z.array(z.string().uuid()).optional().default([]),
  assistant_ids: z.array(z.string().uuid()).optional().default([]),
});
export type CalendarQrAttendanceInput = z.infer<
  typeof CalendarQrAttendanceInputSchema
>;

export const CalendarEventQrMetaSchema = z.object({
  session_id: z.string().uuid(),
  has_qr: z.boolean(),
  qr_is_open: z.boolean(),
  qr_expires_at: z.string(),
  geofence_enabled: z.boolean(),
  location_name: z.string().nullable(),
  can_manage_qr: z.boolean(),
  is_creator: z.boolean(),
});
export type CalendarEventQrMetaDto = z.infer<typeof CalendarEventQrMetaSchema>;

export const UpdateQrSessionStateInputSchema = z
  .object({
    qr_is_open: z.boolean().optional(),
    close_time: z
      .string()
      .trim()
      .regex(HHMM_REGEX, 'Format jam tutup QR harus HH:MM (00:00 - 23:59)')
      .optional(),
    qr_expires_at: z.string().trim().optional(),
  })
  .refine(
    (d) =>
      d.qr_is_open !== undefined ||
      d.close_time !== undefined ||
      d.qr_expires_at !== undefined,
    { message: 'Minimal satu perubahan status atau jam tutup QR harus diisi' }
  );
export type UpdateQrSessionStateInput = z.infer<
  typeof UpdateQrSessionStateInputSchema
>;

export const VerifyQrScanInputSchema = z.object({
  qr_token: z.string().trim().min(8, 'Token QR tidak valid'),
  lat: z.number().finite().min(-90).max(90).optional().nullable(),
  lng: z.number().finite().min(-180).max(180).optional().nullable(),
});
export type VerifyQrScanInput = z.infer<typeof VerifyQrScanInputSchema>;

export const CheckInAttendanceInputSchema = VerifyQrScanInputSchema.extend({
  selfie_url: z.string().trim().min(1, 'Foto selfie wajib diunggah'),
});
export type CheckInAttendanceInput = z.infer<
  typeof CheckInAttendanceInputSchema
>;

export const UpdateAttendanceRecordStatusInputSchema = z.object({
  status: AttendanceStatusSchema,
  note: z.string().trim().max(300, 'Catatan maksimal 300 karakter').optional().nullable(),
});
export type UpdateAttendanceRecordStatusInput = z.infer<
  typeof UpdateAttendanceRecordStatusInputSchema
>;

export const CalendarEventSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string().nullable().optional(),
  location: z.string().nullable().optional(),
  start_date: z.string().min(4),
  end_date: z.string().min(4),
  category: z.string().default('Agenda Lab'),
  created_by: z.string().uuid().nullable().optional(),
  attendance_qr: CalendarEventQrMetaSchema.nullable().optional(),
});
export type CalendarEventDto = z.infer<typeof CalendarEventSchema>;

export const UpsertCalendarEventInputSchema = z.object({
  title: z.string().trim().min(3, 'Judul agenda minimal 3 karakter'),
  description: z.string().trim().optional().nullable(),
  location: z.string().trim().optional().nullable(),
  start_date: z.string().trim().min(4, 'Waktu mulai wajib diisi'),
  end_date: z.string().trim().min(4, 'Waktu selesai wajib diisi'),
  category: z.string().trim().optional().default('Agenda Lab'),
  qr_attendance: CalendarQrAttendanceInputSchema.optional().nullable(),
});
export type UpsertCalendarEventInput = z.infer<
  typeof UpsertCalendarEventInputSchema
>;

export const UpdateGoogleCalendarConfigInputSchema = z.object({
  calendar_id: z.string().trim().min(3, 'Google Calendar ID wajib diisi'),
  account_email: z.string().trim().email('Email akun Google Lab tidak valid'),
  api_token: z.string().trim().optional().nullable(),
});
export type UpdateGoogleCalendarConfigInput = z.infer<
  typeof UpdateGoogleCalendarConfigInputSchema
>;

export const NEWS_TARGET_AUDIENCES = ['INTERNAL', 'PUBLIC', 'BOTH'] as const;
export const NewsTargetAudienceSchema = z.enum(NEWS_TARGET_AUDIENCES);
export type NewsTargetAudience = z.infer<typeof NewsTargetAudienceSchema>;

export const UpsertNewsArticleInputSchema = z.object({
  title: z.string().trim().min(3, 'Judul berita minimal 3 karakter'),
  category: z.string().trim().min(2, 'Kategori berita wajib diisi'),
  content: z.string().trim().min(10, 'Isi artikel minimal 10 karakter'),
  cover_url: SafeUrlOrUploadSchema.optional().nullable(),
  target_audience: NewsTargetAudienceSchema.default('INTERNAL'),
  is_featured: z.boolean().default(false),
  is_published: z.boolean().default(true),
});
export type UpsertNewsArticleInput = z.infer<
  typeof UpsertNewsArticleInputSchema
>;

export const ReorderNewsInputSchema = z.object({
  direction: z.enum(['UP', 'DOWN']),
});
export type ReorderNewsInput = z.infer<typeof ReorderNewsInputSchema>;

export const UpsertCmsSectionInputSchema = z.object({
  title: z.string().trim().min(2, 'Judul section wajib diisi'),
  subtitle: z.string().trim().optional().nullable(),
  banner_url: SafeUrlOrUploadSchema.optional().nullable(),
  content_json: z.record(z.string(), z.unknown()).optional().nullable(),
});
export type UpsertCmsSectionInput = z.infer<typeof UpsertCmsSectionInputSchema>;

export const UpsertCmsItemInputSchema = z.object({
  title: z.string().trim().min(2, 'Judul item CMS wajib diisi'),
  description: z.string().trim().optional().nullable(),
  image_url: SafeUrlOrUploadSchema.optional().nullable(),
  link_url: SafeUrlOrUploadSchema.optional().nullable(),
  sort_order: z.number().int().optional().default(0),
});
export type UpsertCmsItemInput = z.infer<typeof UpsertCmsItemInputSchema>;

export const UI_KIT_V2_TOKENS = {
  colors: {
    canvasOuter: '#ECEEF2',
    appShell: '#F4F5F6',
    workspace: '#FFFFFF',
    subtleSurface: '#F8F9FA',
    borderDefault: '#E5E7EB',
    borderRowDivider: '#EAECF0',
    borderInput: '#D1D5DB',
    textPrimary: '#111827',
    textSecondary: '#4B5563',
    textMuted: '#6B7280',
    textSubtle: '#9CA3AF',
    ctaDark: '#1E242B',
    accentBlue: '#2563EB',
    accentBlueTint: '#EFF6FF',
    accentBlueBorder: '#BFDBFE',
    successText: '#15803D',
    successTint: '#ECFDF5',
    warningText: '#B45309',
    warningTint: '#FEF3C7',
    dangerText: '#DC2626',
    dangerTint: '#FEF2F2',
  },
  gradients: {
    softModalHeader:
      'linear-gradient(180deg, #E6E9F8 0%, #EFF1FB 40%, #FAFBFD 75%, #FFFFFF 100%)',
  },
} as const;

export interface ErpNavItem {
  id: string;
  label: string;
  href: string;
  group: 'Utama' | 'Periode' | 'Akun & Sistem';
  ruleKey?: JabatanRuleKey;
  deferred?: boolean;
  badgeCount?: number;
}

export const ERP_SIDEBAR_ITEMS: readonly ErpNavItem[] = [
  { id: 'dashboard', label: 'Dashboard', href: '/', group: 'Utama', deferred: false },
  {
    id: 'asisten',
    label: 'Data Asisten',
    href: '/asisten',
    group: 'Utama',
    ruleKey: 'master.asisten',
    deferred: false,
  },
  {
    id: 'proker',
    label: 'Program Kerja',
    href: '/proker',
    group: 'Utama',
    deferred: false,
  },
  {
    id: 'kas-asisten',
    label: 'Kas Asisten',
    href: '/keuangan',
    group: 'Utama',
    ruleKey: 'kas.asisten',
    deferred: false,
  },
  {
    id: 'pengajuan-kas',
    label: 'Pengajuan Kas',
    href: '/keuangan/pengajuan',
    group: 'Periode',
    ruleKey: 'kas.pengajuan',
    deferred: false,
  },
  {
    id: 'kalender',
    label: 'Kalender Lab',
    href: '/kalender',
    group: 'Periode',
    ruleKey: 'kalender.lab',
    deferred: false,
  },
  {
    id: 'kamera',
    label: 'Kamera',
    href: '/kamera',
    group: 'Periode',
    ruleKey: 'absensi.scan',
    deferred: false,
  },
  {
    id: 'draft',
    label: 'Draft',
    href: '/draft',
    group: 'Periode',
    ruleKey: 'draft.access',
    deferred: false,
  },
  {
    id: 'berita',
    label: 'Berita Internal',
    href: '/berita',
    group: 'Periode',
    deferred: false,
  },
  {
    id: 'berita-kelola',
    label: 'Kelola Berita',
    href: '/berita/kelola',
    group: 'Periode',
    ruleKey: 'berita.kelola',
    deferred: false,
  },
  {
    id: 'cms',
    label: 'Profile CMS',
    href: '/cms',
    group: 'Periode',
    ruleKey: 'cms.manage',
    deferred: true,
  },
  {
    id: 'reset-password',
    label: 'Reset Password',
    href: '/reset-password',
    group: 'Periode',
    ruleKey: 'reset_pw.acc',
    deferred: false,
  },
  {
    id: 'profil',
    label: 'Profil Saya',
    href: '/profil',
    group: 'Akun & Sistem',
    deferred: false,
  },
  {
    id: 'settings',
    label: 'Settings & RBAC',
    href: '/settings',
    group: 'Akun & Sistem',
    ruleKey: 'settings.access',
    deferred: false,
  },
] as const;

export function resolveNavHref(item: Pick<ErpNavItem, 'href' | 'deferred'>): string {
  return item.deferred ? '/coming-soon' : item.href;
}

// ============================================================================
// M6 — Official MCP Server & Per-Account Bearer Token Contracts (ADR-019)
// ============================================================================

export const McpTokenAuthTypeSchema = z.enum(['personal', 'oauth']);
export type McpTokenAuthType = z.infer<typeof McpTokenAuthTypeSchema>;

export const McpTokenDtoSchema = z.object({
  id: z.string().uuid(),
  assistant_id: z.string().uuid(),
  name: z.string().min(1),
  auth_type: McpTokenAuthTypeSchema.default('personal'),
  oauth_client_id: z.string().nullable().default(null),
  token_prefix: z.string().min(1),
  is_active: z.boolean(),
  expires_at: z.union([z.string(), z.date()]).nullable().default(null),
  last_used_at: z.union([z.string(), z.date()]).nullable(),
  revoked_at: z.union([z.string(), z.date()]).nullable(),
  created_at: z.union([z.string(), z.date()]),
});
export type McpTokenDto = z.infer<typeof McpTokenDtoSchema>;

export const AdminMcpTokenDtoSchema = McpTokenDtoSchema.extend({
  assistant: z.object({
    id: z.string().uuid(),
    nim: z.string(),
    full_name: z.string().nullable(),
    nickname: z.string().nullable(),
    status: z.string(),
    jabatan_name: z.string().nullable(),
  }),
});
export type AdminMcpTokenDto = z.infer<typeof AdminMcpTokenDtoSchema>;

export const CreateMcpTokenInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Nama label token minimal 2 karakter')
    .max(60, 'Nama label token maksimal 60 karakter'),
});
export type CreateMcpTokenInput = z.infer<typeof CreateMcpTokenInputSchema>;

export const CreateMcpTokenResponseSchema = z.object({
  token: McpTokenDtoSchema,
  raw_token: z.string().min(16),
});
export type CreateMcpTokenResponse = z.infer<typeof CreateMcpTokenResponseSchema>;

// ============================================================================
// M17 — Multi-Channel Notifications, Role Policies & User Preferences
// ============================================================================

export const NOTIFICATION_MODULES = [
  'proker',
  'finance',
  'reset_password',
  'calendar',
  'news',
  'account',
] as const;
export const NotificationModuleSchema = z.enum(NOTIFICATION_MODULES);
export type NotificationModule = z.infer<typeof NotificationModuleSchema>;

export const NOTIFICATION_POLICY_SCOPES = ['JABATAN', 'PROKER_ROLE'] as const;
export const NotificationPolicyScopeSchema = z.enum(NOTIFICATION_POLICY_SCOPES);
export type NotificationPolicyScope = z.infer<typeof NotificationPolicyScopeSchema>;

export const NOTIFICATION_EVENT_KEYS = [
  'proker.lead_assigned',
  'proker.member_assigned',
  'proker.task_created',
  'proker.progress_submitted',
  'proker.progress_reviewed',
  'proker.status_changed',
  'proker.task_deadline_reminder',
  'finance.request_created',
  'finance.request_approved',
  'finance.request_rejected',
  'finance.dues_checked',
  'reset_pw.request_created',
  'calendar.event_changed',
  'calendar.event_reminder',
  'news.internal_published',
  'account.jabatan_changed',
  'account.mcp_token_revoked',
] as const;
export const NotificationEventKeySchema = z.enum(NOTIFICATION_EVENT_KEYS);
export type NotificationEventKey = z.infer<typeof NotificationEventKeySchema>;

export interface NotificationEventCatalogItem {
  key: NotificationEventKey;
  code: string;
  module: NotificationModule;
  scopeType: NotificationPolicyScope;
  label: string;
  description: string;
  defaultInApp: boolean;
  defaultPush: boolean;
}

export const NOTIFICATION_EVENT_CATALOG: readonly NotificationEventCatalogItem[] = [
  {
    key: 'proker.lead_assigned',
    code: '1.1',
    module: 'proker',
    scopeType: 'JABATAN',
    label: 'Ditunjuk Jadi Ketua Pelaksana',
    description: 'Notifikasi saat ditunjuk Manager sebagai Ketua Pelaksana pada slot proker baru.',
    defaultInApp: true,
    defaultPush: true,
  },
  {
    key: 'proker.member_assigned',
    code: '1.2',
    module: 'proker',
    scopeType: 'PROKER_ROLE',
    label: 'Ditambahkan / Diatur di Panitia Proker',
    description: 'Notifikasi saat masuk ke kepanitiaan proker atau role & divisi proker diatur.',
    defaultInApp: true,
    defaultPush: true,
  },
  {
    key: 'proker.task_created',
    code: '1.3',
    module: 'proker',
    scopeType: 'PROKER_ROLE',
    label: 'Task Kanban Baru Dibuat',
    description: 'Notifikasi saat task Kanban baru ditambahkan pada divisi Anda atau Semua Divisi.',
    defaultInApp: true,
    defaultPush: true,
  },
  {
    key: 'proker.progress_submitted',
    code: '1.4',
    module: 'proker',
    scopeType: 'PROKER_ROLE',
    label: 'Pengajuan ACC Progres Task',
    description: 'Notifikasi bagi role berizin ACC saat ada panitia mengajukan perubahan status task.',
    defaultInApp: true,
    defaultPush: true,
  },
  {
    key: 'proker.progress_reviewed',
    code: '1.5',
    module: 'proker',
    scopeType: 'PROKER_ROLE',
    label: 'Progres Task Di-ACC / Ditolak',
    description: 'Notifikasi saat pengajuan progres task disetujui ke Done atau dikembalikan.',
    defaultInApp: true,
    defaultPush: true,
  },
  {
    key: 'proker.status_changed',
    code: '1.6',
    module: 'proker',
    scopeType: 'PROKER_ROLE',
    label: 'Status Proker Berubah',
    description: 'Notifikasi saat status proker berubah (Berjalan, Paused, Selesai, atau Dibatalkan).',
    defaultInApp: true,
    defaultPush: false,
  },
  {
    key: 'proker.task_deadline_reminder',
    code: '1.7',
    module: 'proker',
    scopeType: 'PROKER_ROLE',
    label: 'Pengingat Deadline Task (H-1)',
    description: 'Pengingat otomatis H-1 untuk task Kanban yang belum berstatus Done.',
    defaultInApp: true,
    defaultPush: true,
  },
  {
    key: 'finance.request_created',
    code: '2.1',
    module: 'finance',
    scopeType: 'JABATAN',
    label: 'Pengajuan Kas Baru Masuk',
    description: 'Notifikasi bagi pengelola kas saat ada pengajuan dana atau iuran kas baru (Pending).',
    defaultInApp: true,
    defaultPush: true,
  },
  {
    key: 'finance.request_approved',
    code: '2.2',
    module: 'finance',
    scopeType: 'JABATAN',
    label: 'Pengajuan Kas Disetujui',
    description: 'Notifikasi bagi pengaju saat pengajuan dana/kas disetujui.',
    defaultInApp: true,
    defaultPush: true,
  },
  {
    key: 'finance.request_rejected',
    code: '2.3',
    module: 'finance',
    scopeType: 'JABATAN',
    label: 'Pengajuan Kas Ditolak',
    description: 'Notifikasi bagi pengaju saat pengajuan dana/kas ditolak beserta alasannya.',
    defaultInApp: true,
    defaultPush: true,
  },
  {
    key: 'finance.dues_checked',
    code: '2.4',
    module: 'finance',
    scopeType: 'JABATAN',
    label: 'Iuran Uang Kas Dicentang Lunas',
    description: 'Notifikasi saat status pembayaran uang kas Anda dicentang lunas oleh Bendahara.',
    defaultInApp: true,
    defaultPush: false,
  },
  {
    key: 'reset_pw.request_created',
    code: '3.1',
    module: 'reset_password',
    scopeType: 'JABATAN',
    label: 'Permintaan Reset Password Baru',
    description: 'Notifikasi bagi approver saat ada asisten mengajukan reset password.',
    defaultInApp: true,
    defaultPush: true,
  },
  {
    key: 'calendar.event_changed',
    code: '4.1',
    module: 'calendar',
    scopeType: 'JABATAN',
    label: 'Agenda Kalender Lab Baru / Diubah',
    description: 'Notifikasi saat agenda Kalender Lab baru ditambahkan atau jadwalnya diperbarui.',
    defaultInApp: true,
    defaultPush: false,
  },
  {
    key: 'calendar.event_reminder',
    code: '4.2',
    module: 'calendar',
    scopeType: 'JABATAN',
    label: 'Pengingat Agenda Kalender Lab',
    description: 'Pengingat otomatis menjelang agenda Kalender Lab (H-1).',
    defaultInApp: true,
    defaultPush: true,
  },
  {
    key: 'news.internal_published',
    code: '5.1',
    module: 'news',
    scopeType: 'JABATAN',
    label: 'Berita Internal Dipublikasikan',
    description: 'Notifikasi saat berita internal baru dipublikasikan (Web Push aktif untuk berita Featured).',
    defaultInApp: true,
    defaultPush: true,
  },
  {
    key: 'account.jabatan_changed',
    code: '6.1',
    module: 'account',
    scopeType: 'JABATAN',
    label: 'Perubahan Jabatan / Divisi Akun',
    description: 'Notifikasi saat Jabatan atau Divisi kepengurusan akun Anda diubah oleh Admin.',
    defaultInApp: true,
    defaultPush: false,
  },
  {
    key: 'account.mcp_token_revoked',
    code: '6.2',
    module: 'account',
    scopeType: 'JABATAN',
    label: 'Token MCP Dicabut Admin',
    description: 'Notifikasi keamanan saat token MCP pribadi Anda dicabut paksa oleh Admin.',
    defaultInApp: true,
    defaultPush: true,
  },
] as const;

export const NotificationItemSchema = z.object({
  id: z.string().uuid(),
  assistant_id: z.string().uuid(),
  event_key: NotificationEventKeySchema,
  module: NotificationModuleSchema,
  title: z.string(),
  body: z.string(),
  action_url: z.string().nullable(),
  entity_type: z.string().nullable(),
  entity_id: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()).default({}),
  is_read: z.boolean(),
  read_at: z.union([z.string(), z.date()]).nullable(),
  created_at: z.union([z.string(), z.date()]),
});
export type NotificationItemDto = z.infer<typeof NotificationItemSchema>;

export const NotificationListResponseSchema = z.object({
  items: z.array(NotificationItemSchema),
  unread_count: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});
export type NotificationListResponseDto = z.infer<typeof NotificationListResponseSchema>;

export const NotificationPreferenceItemSchema = z.object({
  event_key: NotificationEventKeySchema,
  code: z.string(),
  module: NotificationModuleSchema,
  scope_type: NotificationPolicyScopeSchema,
  label: z.string(),
  description: z.string(),
  in_app_enabled: z.boolean(),
  push_enabled: z.boolean(),
  policy_in_app_allowed: z.boolean(),
  policy_push_allowed: z.boolean(),
});
export type NotificationPreferenceItemDto = z.infer<
  typeof NotificationPreferenceItemSchema
>;

export const UpdateNotificationPreferencesInputSchema = z.object({
  preferences: z
    .array(
      z.object({
        event_key: NotificationEventKeySchema,
        in_app_enabled: z.boolean(),
        push_enabled: z.boolean(),
      })
    )
    .min(1, 'Minimal satu preferensi notifikasi harus dikirim'),
});
export type UpdateNotificationPreferencesInput = z.infer<
  typeof UpdateNotificationPreferencesInputSchema
>;

export const NotificationRolePolicySchema = z.object({
  id: z.string().uuid().optional(),
  scope_type: NotificationPolicyScopeSchema,
  scope_key: z.string().min(1),
  event_key: NotificationEventKeySchema,
  in_app_enabled: z.boolean(),
  push_enabled: z.boolean(),
});
export type NotificationRolePolicyDto = z.infer<typeof NotificationRolePolicySchema>;

export const UpdateNotificationRolePoliciesInputSchema = z.object({
  policies: z
    .array(
      z.object({
        scope_type: NotificationPolicyScopeSchema,
        scope_key: z.string().trim().min(1, 'Scope key wajib diisi'),
        event_key: NotificationEventKeySchema,
        in_app_enabled: z.boolean(),
        push_enabled: z.boolean(),
      })
    )
    .min(1, 'Minimal satu policy notifikasi harus dikirim'),
});
export type UpdateNotificationRolePoliciesInput = z.infer<
  typeof UpdateNotificationRolePoliciesInputSchema
>;

export const PushSubscriptionInputSchema = z.object({
  endpoint: z
    .string()
    .trim()
    .url('Endpoint push subscription harus berupa URL valid')
    .refine((url) => url.startsWith('https://') || url.startsWith('http://'), {
      message: 'Protokol endpoint push harus http atau https',
    }),
  keys: z.object({
    p256dh: z.string().trim().min(8, 'Kunci p256dh tidak valid'),
    auth: z.string().trim().min(4, 'Kunci auth tidak valid'),
  }),
  user_agent: z.string().trim().max(300).optional().nullable(),
});
export type PushSubscriptionInput = z.infer<typeof PushSubscriptionInputSchema>;

export const UnsubscribePushInputSchema = z.object({
  endpoint: z.string().trim().url('Endpoint push tidak valid'),
});
export type UnsubscribePushInput = z.infer<typeof UnsubscribePushInputSchema>;

export * from './xlsx-nim.js';
