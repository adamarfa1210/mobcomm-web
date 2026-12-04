import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const auditLogs = pgTable('audit_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  entity_type: text('entity_type').notNull(),
  entity_id: text('entity_id').notNull(),
  action: text('action').notNull(),
  performed_by: text('performed_by').notNull(),
  details: jsonb('details').$type<Record<string, unknown> | null>().default(null),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export type AuditLogRow = typeof auditLogs.$inferSelect;
export type NewAuditLogRow = typeof auditLogs.$inferInsert;

export const jabatanPositions = pgTable('jabatan_positions', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull().unique(),
  description: text('description'),
  category: text('category').default('INTI').notNull(),
  sort_order: integer('sort_order').default(0).notNull(),
  exclude_from_count: boolean('exclude_from_count').default(false).notNull(),
  is_system: boolean('is_system').default(false).notNull(),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export type JabatanPositionRow = typeof jabatanPositions.$inferSelect;

export const labDivisions = pgTable('lab_divisions', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull().unique(),
  description: text('description'),
  sort_order: integer('sort_order').default(0).notNull(),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export type LabDivisionRow = typeof labDivisions.$inferSelect;

export const jabatanPermissions = pgTable(
  'jabatan_permissions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    jabatan_id: uuid('jabatan_id')
      .notNull()
      .references(() => jabatanPositions.id, { onDelete: 'cascade' }),
    rule_key: text('rule_key').notNull(),
    access_level: text('access_level').notNull(),
  },
  (table) => [
    uniqueIndex('jabatan_permissions_jabatan_rule_idx').on(
      table.jabatan_id,
      table.rule_key
    ),
  ]
);

export type JabatanPermissionRow = typeof jabatanPermissions.$inferSelect;

export const prokerRolePermissions = pgTable(
  'proker_role_permissions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    proker_role: text('proker_role').notNull(),
    rule_key: text('rule_key').notNull(),
    access_level: text('access_level').notNull(),
  },
  (table) => [
    uniqueIndex('proker_role_permissions_role_rule_idx').on(
      table.proker_role,
      table.rule_key
    ),
  ]
);

export type ProkerRolePermissionRow = typeof prokerRolePermissions.$inferSelect;

export const assistants = pgTable('assistants', {
  id: uuid('id').defaultRandom().primaryKey(),
  nim: text('nim').notNull().unique(),
  password_hash: text('password_hash').notNull(),
  full_name: text('full_name'),
  nickname: text('nickname'),
  assistant_code: text('assistant_code'),
  birth_date: text('birth_date'),
  avatar_url: text('avatar_url'),
  jabatan_id: uuid('jabatan_id')
    .notNull()
    .references(() => jabatanPositions.id, { onDelete: 'restrict' }),
  division_id: uuid('division_id').references(() => labDivisions.id, {
    onDelete: 'restrict',
  }),
  prodi: text('prodi'),
  angkatan: text('angkatan'),
  whatsapp_number: text('whatsapp_number'),
  instagram: text('instagram'),
  status: text('status').default('Aktif').notNull(),
  profile_completed: boolean('profile_completed').default(false).notNull(),
  must_change_password: boolean('must_change_password').default(false).notNull(),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export type AssistantRow = typeof assistants.$inferSelect;

export const sessions = pgTable('sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  assistant_id: uuid('assistant_id')
    .notNull()
    .references(() => assistants.id, { onDelete: 'cascade' }),
  token_hash: text('token_hash').notNull().unique(),
  expires_at: timestamp('expires_at', { withTimezone: true }).notNull(),
  revoked_at: timestamp('revoked_at', { withTimezone: true }),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export type SessionRow = typeof sessions.$inferSelect;

export const passwordResetRequests = pgTable('password_reset_requests', {
  id: uuid('id').defaultRandom().primaryKey(),
  assistant_id: uuid('assistant_id')
    .notNull()
    .references(() => assistants.id, { onDelete: 'cascade' }),
  reason: text('reason').notNull(),
  rejection_note: text('rejection_note'),
  status: text('status').default('PENDING').notNull(),
  reviewed_by: uuid('reviewed_by').references(() => assistants.id, {
    onDelete: 'set null',
  }),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export type PasswordResetRequestRow = typeof passwordResetRequests.$inferSelect;

export const financeTransactions = pgTable('finance_transactions', {
  id: uuid('id').defaultRandom().primaryKey(),
  type: text('type').notNull(),
  category: text('category').notNull(),
  proker_id: uuid('proker_id'),
  source_or_target: text('source_or_target').notNull(),
  amount: integer('amount').notNull(),
  transaction_date: text('transaction_date').notNull(),
  external_ref: text('external_ref').unique(),
  description: text('description'),
  proof_url: text('proof_url'),
  status: text('status').default('Pending').notNull(),
  rejection_note: text('rejection_note'),
  requested_by: uuid('requested_by')
    .notNull()
    .references(() => assistants.id, { onDelete: 'cascade' }),
  approved_by: uuid('approved_by').references(() => assistants.id, {
    onDelete: 'set null',
  }),
  approved_at: timestamp('approved_at', { withTimezone: true }),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export type FinanceTransactionRow = typeof financeTransactions.$inferSelect;

export const financeDuesPeriods = pgTable('finance_dues_periods', {
  period_key: text('period_key').primaryKey(),
  label: text('label').notNull(),
  start_month: text('start_month').notNull(),
  months_count: integer('months_count').default(12).notNull(),
  monthly_amount: integer('monthly_amount').default(15000).notNull(),
  is_active: boolean('is_active').default(true).notNull(),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export type FinanceDuesPeriodRow = typeof financeDuesPeriods.$inferSelect;

export const assistantDuesPayments = pgTable(
  'assistant_dues_payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    assistant_id: uuid('assistant_id')
      .notNull()
      .references(() => assistants.id, { onDelete: 'cascade' }),
    period_key: text('period_key')
      .notNull()
      .references(() => financeDuesPeriods.period_key, { onDelete: 'cascade' }),
    month_key: text('month_key').notNull(),
    is_paid: boolean('is_paid').default(false).notNull(),
    amount: integer('amount').default(15000).notNull(),
    paid_at: timestamp('paid_at', { withTimezone: true }),
    transaction_id: uuid('transaction_id').references(
      () => financeTransactions.id,
      { onDelete: 'set null' }
    ),
    updated_by: uuid('updated_by').references(() => assistants.id, {
      onDelete: 'set null',
    }),
    updated_at: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('assistant_dues_payments_unique_idx').on(
      table.assistant_id,
      table.period_key,
      table.month_key
    ),
  ]
);

export type AssistantDuesPaymentRow = typeof assistantDuesPayments.$inferSelect;

export const prokers = pgTable('prokers', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  cover_image_url: text('cover_image_url'),
  status: text('status').default('PERLU_DILENGKAPI').notNull(),
  lead_assistant_id: uuid('lead_assistant_id')
    .notNull()
    .references(() => assistants.id, { onDelete: 'restrict' }),
  start_date: text('start_date'),
  end_date: text('end_date'),
  paused_at: timestamp('paused_at', { withTimezone: true }),
  created_by: uuid('created_by')
    .notNull()
    .references(() => assistants.id, { onDelete: 'restrict' }),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export type ProkerRow = typeof prokers.$inferSelect;

export const prokerDivisions = pgTable('proker_divisions', {
  id: uuid('id').defaultRandom().primaryKey(),
  proker_id: uuid('proker_id')
    .notNull()
    .references(() => prokers.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  color: text('color').notNull(),
});

export type ProkerDivisionRow = typeof prokerDivisions.$inferSelect;

export const prokerMembers = pgTable(
  'proker_members',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    proker_id: uuid('proker_id')
      .notNull()
      .references(() => prokers.id, { onDelete: 'cascade' }),
    assistant_id: uuid('assistant_id')
      .notNull()
      .references(() => assistants.id, { onDelete: 'cascade' }),
    proker_role: text('proker_role'),
    proker_division_id: uuid('proker_division_id').references(
      () => prokerDivisions.id,
      { onDelete: 'set null' }
    ),
  },
  (table) => [
    uniqueIndex('proker_members_proker_assistant_idx').on(
      table.proker_id,
      table.assistant_id
    ),
  ]
);

export type ProkerMemberRow = typeof prokerMembers.$inferSelect;

export const prokerTasks = pgTable('proker_tasks', {
  id: uuid('id').defaultRandom().primaryKey(),
  proker_id: uuid('proker_id')
    .notNull()
    .references(() => prokers.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  target_division_id: uuid('target_division_id').references(
    () => prokerDivisions.id,
    { onDelete: 'cascade' }
  ),
  is_all_divisions: boolean('is_all_divisions').default(false).notNull(),
  description: text('description'),
  image_urls: jsonb('image_urls').$type<string[]>().default([]).notNull(),
  external_links: jsonb('external_links').$type<string[]>().default([]).notNull(),
  due_date: text('due_date'),
  status: text('status').default('Pending').notNull(),
  is_hidden: boolean('is_hidden').default(false).notNull(),
  created_by: uuid('created_by')
    .notNull()
    .references(() => assistants.id, { onDelete: 'restrict' }),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export type ProkerTaskRow = typeof prokerTasks.$inferSelect;

export const taskStatusRequests = pgTable('task_status_requests', {
  id: uuid('id').defaultRandom().primaryKey(),
  task_id: uuid('task_id')
    .notNull()
    .references(() => prokerTasks.id, { onDelete: 'cascade' }),
  requested_by: uuid('requested_by')
    .notNull()
    .references(() => assistants.id, { onDelete: 'cascade' }),
  target_status: text('target_status').notNull(),
  progress_description: text('progress_description').notNull(),
  image_urls: jsonb('image_urls').$type<string[]>().default([]).notNull(),
  external_links: jsonb('external_links').$type<string[]>().default([]).notNull(),
  approval_status: text('approval_status').default('PENDING').notNull(),
  reviewed_by: uuid('reviewed_by').references(() => assistants.id, {
    onDelete: 'set null',
  }),
  reviewed_at: timestamp('reviewed_at', { withTimezone: true }),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export type TaskStatusRequestRow = typeof taskStatusRequests.$inferSelect;

export const systemSettings = pgTable('system_settings', {
  key: text('key').primaryKey(),
  encrypted_value: text('encrypted_value').notNull(),
  updated_by: uuid('updated_by').references(() => assistants.id, {
    onDelete: 'set null',
  }),
  updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export type SystemSettingRow = typeof systemSettings.$inferSelect;

export const newsArticles = pgTable('news_articles', {
  id: uuid('id').defaultRandom().primaryKey(),
  title: text('title').notNull(),
  slug: text('slug').notNull().unique(),
  category: text('category').notNull(),
  content: text('content').notNull(),
  cover_url: text('cover_url'),
  target_audience: text('target_audience').default('INTERNAL').notNull(),
  is_featured: boolean('is_featured').default(false).notNull(),
  is_published: boolean('is_published').default(true).notNull(),
  sort_order: integer('sort_order').default(0).notNull(),
  created_by: uuid('created_by')
    .notNull()
    .references(() => assistants.id, { onDelete: 'restrict' }),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export type NewsArticleRow = typeof newsArticles.$inferSelect;

export const cmsSections = pgTable('cms_sections', {
  id: uuid('id').defaultRandom().primaryKey(),
  section_key: text('section_key').notNull().unique(),
  title: text('title').notNull(),
  subtitle: text('subtitle'),
  banner_url: text('banner_url'),
  content_json: jsonb('content_json')
    .$type<Record<string, unknown> | null>()
    .default(null),
  updated_by: uuid('updated_by').references(() => assistants.id, {
    onDelete: 'set null',
  }),
  updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export type CmsSectionRow = typeof cmsSections.$inferSelect;

export const cmsItems = pgTable('cms_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  section_id: uuid('section_id')
    .notNull()
    .references(() => cmsSections.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  description: text('description'),
  image_url: text('image_url'),
  link_url: text('link_url'),
  sort_order: integer('sort_order').default(0).notNull(),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export type CmsItemRow = typeof cmsItems.$inferSelect;

export const calendarCategories = pgTable('calendar_categories', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull().unique(),
  color: text('color').default('blue').notNull(),
  sort_order: integer('sort_order').default(0).notNull(),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export type CalendarCategoryRow = typeof calendarCategories.$inferSelect;

export const calendarEvents = pgTable('calendar_events', {
  id: text('id').primaryKey(),
  calendar_id: text('calendar_id').notNull(),
  title: text('title').notNull(),
  description: text('description'),
  location: text('location'),
  start_date: text('start_date').notNull(),
  end_date: text('end_date').notNull(),
  category: text('category').default('Agenda Lab').notNull(),
  created_by: uuid('created_by').references(() => assistants.id, {
    onDelete: 'set null',
  }),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export type CalendarEventRow = typeof calendarEvents.$inferSelect;

export const attendanceLocations = pgTable('attendance_locations', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull().unique(),
  latitude: doublePrecision('latitude').notNull(),
  longitude: doublePrecision('longitude').notNull(),
  radius_meters: integer('radius_meters').default(100).notNull(),
  is_active: boolean('is_active').default(true).notNull(),
  sort_order: integer('sort_order').default(0).notNull(),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export type AttendanceLocationRow = typeof attendanceLocations.$inferSelect;

export const meetingRolePermissions = pgTable(
  'meeting_role_permissions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    meeting_role: text('meeting_role').notNull(),
    rule_key: text('rule_key').notNull(),
    access_level: text('access_level').notNull(),
  },
  (table) => [
    uniqueIndex('meeting_role_permissions_role_rule_idx').on(
      table.meeting_role,
      table.rule_key
    ),
  ]
);

export type MeetingRolePermissionRow = typeof meetingRolePermissions.$inferSelect;

export const meetingAttendanceSessions = pgTable('meeting_attendance_sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  calendar_event_id: text('calendar_event_id')
    .notNull()
    .unique()
    .references(() => calendarEvents.id, { onDelete: 'cascade' }),
  created_by: uuid('created_by').references(() => assistants.id, {
    onDelete: 'set null',
  }),
  qr_token: text('qr_token').notNull().unique(),
  qr_is_open: boolean('qr_is_open').default(true).notNull(),
  qr_expires_at: timestamp('qr_expires_at', { withTimezone: true }).notNull(),
  geofence_enabled: boolean('geofence_enabled').default(false).notNull(),
  location_id: uuid('location_id').references(() => attendanceLocations.id, {
    onDelete: 'set null',
  }),
  location_name: text('location_name'),
  target_lat: doublePrecision('target_lat'),
  target_lng: doublePrecision('target_lng'),
  radius_meters: integer('radius_meters'),
  participant_mode: text('participant_mode').notNull(),
  participant_scope_ids: jsonb('participant_scope_ids')
    .$type<string[]>()
    .default([])
    .notNull(),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export type MeetingAttendanceSessionRow =
  typeof meetingAttendanceSessions.$inferSelect;

export const meetingAttendanceRecords = pgTable(
  'meeting_attendance_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    session_id: uuid('session_id')
      .notNull()
      .references(() => meetingAttendanceSessions.id, { onDelete: 'cascade' }),
    assistant_id: uuid('assistant_id')
      .notNull()
      .references(() => assistants.id, { onDelete: 'cascade' }),
    participation_tag: text('participation_tag').notNull(),
    status: text('status').default('TIDAK_HADIR').notNull(),
    checked_in_at: timestamp('checked_in_at', { withTimezone: true }),
    selfie_url: text('selfie_url'),
    checkin_lat: doublePrecision('checkin_lat'),
    checkin_lng: doublePrecision('checkin_lng'),
    distance_meters: integer('distance_meters'),
    is_manual_override: boolean('is_manual_override').default(false).notNull(),
    override_by: uuid('override_by').references(() => assistants.id, {
      onDelete: 'set null',
    }),
    override_note: text('override_note'),
    created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('meeting_attendance_records_session_assistant_idx').on(
      table.session_id,
      table.assistant_id
    ),
  ]
);

export type MeetingAttendanceRecordRow =
  typeof meetingAttendanceRecords.$inferSelect;

export const draftItems = pgTable(
  'draft_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    draft_type: text('draft_type').notNull(),
    title: text('title').notNull(),
    reference_id: text('reference_id').notNull(),
    owner_assistant_id: uuid('owner_assistant_id').references(
      () => assistants.id,
      { onDelete: 'set null' }
    ),
    status: text('status').default('ACTIVE').notNull(),
    metadata_json: jsonb('metadata_json')
      .$type<Record<string, unknown>>()
      .default({})
      .notNull(),
    created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('draft_items_type_reference_idx').on(
      table.draft_type,
      table.reference_id
    ),
  ]
);

export type DraftItemRow = typeof draftItems.$inferSelect;

export const agentTokens = pgTable('agent_tokens', {
  id: uuid('id').defaultRandom().primaryKey(),
  assistant_id: uuid('assistant_id')
    .notNull()
    .references(() => assistants.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  auth_type: text('auth_type').default('personal').notNull(),
  oauth_client_id: text('oauth_client_id'),
  token_hash: text('token_hash').notNull().unique(),
  refresh_token_hash: text('refresh_token_hash').unique(),
  token_prefix: text('token_prefix').notNull(),
  is_active: boolean('is_active').default(true).notNull(),
  expires_at: timestamp('expires_at', { withTimezone: true }),
  last_used_at: timestamp('last_used_at', { withTimezone: true }),
  revoked_at: timestamp('revoked_at', { withTimezone: true }),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export type AgentTokenRow = typeof agentTokens.$inferSelect;

export const oauthClients = pgTable('oauth_clients', {
  client_id: text('client_id').primaryKey(),
  client_secret_hash: text('client_secret_hash'),
  client_name: text('client_name').notNull(),
  redirect_uris: jsonb('redirect_uris').$type<string[]>().notNull(),
  grant_types: jsonb('grant_types').$type<string[]>().notNull(),
  token_endpoint_auth_method: text('token_endpoint_auth_method').notNull(),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export type OAuthClientRow = typeof oauthClients.$inferSelect;

export const oauthAuthorizationCodes = pgTable('oauth_authorization_codes', {
  code_hash: text('code_hash').primaryKey(),
  client_id: text('client_id')
    .notNull()
    .references(() => oauthClients.client_id, { onDelete: 'cascade' }),
  assistant_id: uuid('assistant_id')
    .notNull()
    .references(() => assistants.id, { onDelete: 'cascade' }),
  redirect_uri: text('redirect_uri').notNull(),
  code_challenge: text('code_challenge').notNull(),
  code_challenge_method: text('code_challenge_method').notNull(),
  scope: text('scope').notNull(),
  expires_at: timestamp('expires_at', { withTimezone: true }).notNull(),
  used_at: timestamp('used_at', { withTimezone: true }),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export type OAuthAuthorizationCodeRow = typeof oauthAuthorizationCodes.$inferSelect;

// ============================================================================
// M17 — Multi-Channel Notifications, Role Policies, User Preferences & Web Push
// ============================================================================

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    assistant_id: uuid('assistant_id')
      .notNull()
      .references(() => assistants.id, { onDelete: 'cascade' }),
    event_key: text('event_key').notNull(),
    module: text('module').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    action_url: text('action_url'),
    entity_type: text('entity_type'),
    entity_id: text('entity_id'),
    metadata: jsonb('metadata')
      .$type<Record<string, unknown>>()
      .default({})
      .notNull(),
    dedupe_key: text('dedupe_key').unique(),
    is_read: boolean('is_read').default(false).notNull(),
    read_at: timestamp('read_at', { withTimezone: true }),
    created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_notifications_assistant_read_created').on(
      table.assistant_id,
      table.is_read,
      table.created_at
    ),
  ]
);

export type NotificationRow = typeof notifications.$inferSelect;
export type NewNotificationRow = typeof notifications.$inferInsert;

export const notificationRolePolicies = pgTable(
  'notification_role_policies',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    scope_type: text('scope_type').notNull(),
    scope_key: text('scope_key').notNull(),
    event_key: text('event_key').notNull(),
    in_app_enabled: boolean('in_app_enabled').default(true).notNull(),
    push_enabled: boolean('push_enabled').default(true).notNull(),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('notification_role_policies_scope_event_idx').on(
      table.scope_type,
      table.scope_key,
      table.event_key
    ),
  ]
);

export type NotificationRolePolicyRow = typeof notificationRolePolicies.$inferSelect;

export const notificationUserPreferences = pgTable(
  'notification_user_preferences',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    assistant_id: uuid('assistant_id')
      .notNull()
      .references(() => assistants.id, { onDelete: 'cascade' }),
    event_key: text('event_key').notNull(),
    in_app_enabled: boolean('in_app_enabled').default(true).notNull(),
    push_enabled: boolean('push_enabled').default(true).notNull(),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('notification_user_preferences_assistant_event_idx').on(
      table.assistant_id,
      table.event_key
    ),
  ]
);

export type NotificationUserPreferenceRow =
  typeof notificationUserPreferences.$inferSelect;

export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    assistant_id: uuid('assistant_id')
      .notNull()
      .references(() => assistants.id, { onDelete: 'cascade' }),
    endpoint: text('endpoint').notNull().unique(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    user_agent: text('user_agent'),
    last_used_at: timestamp('last_used_at', { withTimezone: true }),
    created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_push_subscriptions_assistant').on(table.assistant_id),
  ]
);

export type PushSubscriptionRow = typeof pushSubscriptions.$inferSelect;
