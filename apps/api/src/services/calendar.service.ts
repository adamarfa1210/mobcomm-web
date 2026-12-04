import type {
  CalendarEventDto,
  UpdateGoogleCalendarConfigInput,
  UpsertCalendarEventInput,
} from '@mobcomm/shared';
import { and, asc, eq } from 'drizzle-orm';
import crypto from 'node:crypto';
import { getDb, type AppDatabase } from '../db/index.js';
import { calendarEvents, systemSettings } from '../db/schema.js';

export const GOOGLE_CALENDAR_SETTING_KEY = 'google_calendar_config';

export interface GoogleCalendarConfig {
  calendar_id: string;
  account_email: string;
  api_token?: string | null;
}

const INSECURE_PLACEHOLDER_SECRETS = new Set([
  'mobcomm-dev-session-secret-change-in-production-32chars',
  'change-this-session-secret-min-32-chars',
]);

function getCalendarSecret(): string {
  const secret =
    process.env.CALENDAR_ENCRYPTION_KEY ??
    process.env.SESSION_SECRET ??
    (process.env.NODE_ENV === 'production'
      ? ''
      : 'mobcomm-dev-session-secret-change-in-production-32chars');

  if (
    process.env.NODE_ENV === 'production' &&
    (!secret || secret.length < 32 || INSECURE_PLACEHOLDER_SECRETS.has(secret))
  ) {
    throw new Error(
      'CALENDAR_ENCRYPTION_KEY / SESSION_SECRET wajib diisi minimal 32 karakter aman di mode production'
    );
  }
  return secret;
}

function getEncryptionKeyV2(): Buffer {
  return Buffer.from(
    crypto.hkdfSync(
      'sha256',
      getCalendarSecret(),
      'mobcomm-calendar-salt-v2',
      'google-calendar-config',
      32
    )
  );
}

function getLegacyEncryptionKey(): Buffer {
  return crypto.createHash('sha256').update(getCalendarSecret()).digest();
}

export function encryptSettingJson(payload: unknown): string {
  const key = getEncryptionKeyV2();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const jsonText = JSON.stringify(payload);
  const encrypted = Buffer.concat([
    cipher.update(jsonText, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return `v2:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSettingJson<T>(ciphertext: string): T {
  const parts = ciphertext.split(':');
  let key: Buffer;
  let ivHex: string | undefined;
  let tagHex: string | undefined;
  let dataHex: string | undefined;

  if (parts.length === 4 && parts[0] === 'v2') {
    key = getEncryptionKeyV2();
    [, ivHex, tagHex, dataHex] = parts;
  } else if (parts.length === 3) {
    key = getLegacyEncryptionKey();
    [ivHex, tagHex, dataHex] = parts;
  } else {
    throw new Error('Invalid encrypted setting format');
  }

  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(ivHex!, 'hex')
  );
  decipher.setAuthTag(Buffer.from(tagHex!, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex!, 'hex')),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString('utf8')) as T;
}

export interface GoogleCalendarAdapter {
  listEvents(config: GoogleCalendarConfig): Promise<CalendarEventDto[]>;
  createEvent(
    config: GoogleCalendarConfig,
    input: UpsertCalendarEventInput,
    createdByAssistantId?: string | null
  ): Promise<CalendarEventDto>;
  updateEvent(
    config: GoogleCalendarConfig,
    eventId: string,
    input: UpsertCalendarEventInput
  ): Promise<CalendarEventDto | null>;
  deleteEvent(config: GoogleCalendarConfig, eventId: string): Promise<boolean>;
}

export class HybridGoogleCalendarAdapter implements GoogleCalendarAdapter {
  private readonly db?: AppDatabase;
  private readonly storeByCalendarId = new Map<string, CalendarEventDto[]>();

  constructor(db?: AppDatabase) {
    this.db = db;
    if (process.env.NODE_ENV === 'production') {
      getCalendarSecret();
    }
    if (!db) {
      this.seedCalendar('mobcomm-lab-2026@telkomuniversity.ac.id');
    }
  }

  private seedCalendar(calendarId: string): CalendarEventDto[] {
    const existing = this.storeByCalendarId.get(calendarId);
    if (existing) {
      return existing;
    }
    const initial: CalendarEventDto[] = [
      {
        id: 'gcal-evt-01',
        title: 'Rapat Koordinasi Bulanan Asisten Mobcomm',
        description: 'Evaluasi praktikum sistem komunikasi & persiapan riset 5G',
        location: 'Ruang Lab Mobcomm TULT 11.04',
        start_date: '2026-12-03',
        end_date: '2026-12-03',
        category: 'Rapat Internal',
      },
      {
        id: 'gcal-evt-02',
        title: 'Sesi Hands-On USRP B210 & OpenAirInterface',
        description: 'Pelatihan kalibrasi perangkat SDR bagi asisten riset',
        location: 'Lab Riset Mobcomm',
        start_date: '2026-12-10',
        end_date: '2026-12-10',
        category: 'Riset & Praktikum',
      },
      {
        id: 'gcal-evt-03',
        title: 'Maintenance Server & Inventaris Perangkat RF',
        description: 'Pengecekan berkala spectrum analyzer dan antena',
        location: 'Ruang Server Lab Mobcomm',
        start_date: '2026-12-18',
        end_date: '2026-12-18',
        category: 'Operasional Lab',
      },
    ];
    this.storeByCalendarId.set(calendarId, initial);
    return initial;
  }

  async listEvents(config: GoogleCalendarConfig): Promise<CalendarEventDto[]> {
    if (this.db) {
      const rows = await this.db
        .select()
        .from(calendarEvents)
        .where(eq(calendarEvents.calendar_id, config.calendar_id))
        .orderBy(asc(calendarEvents.start_date), asc(calendarEvents.created_at));
      return rows.map((r) => ({
        id: r.id,
        title: r.title,
        description: r.description,
        location: r.location,
        start_date: r.start_date,
        end_date: r.end_date,
        category: r.category,
        created_by: r.created_by ?? null,
      }));
    }
    const events = this.seedCalendar(config.calendar_id);
    return [...events].sort((a, b) => a.start_date.localeCompare(b.start_date));
  }

  async createEvent(
    config: GoogleCalendarConfig,
    input: UpsertCalendarEventInput,
    createdByAssistantId?: string | null
  ): Promise<CalendarEventDto> {
    if (this.db) {
      const [created] = await this.db
        .insert(calendarEvents)
        .values({
          id: `gcal-${crypto.randomUUID().slice(0, 8)}`,
          calendar_id: config.calendar_id,
          title: input.title,
          description: input.description ?? null,
          location: input.location ?? 'Lab Mobcomm',
          start_date: input.start_date,
          end_date: input.end_date,
          category: input.category ?? 'Agenda Lab',
          created_by: createdByAssistantId ?? null,
        })
        .returning();
      return {
        id: created!.id,
        title: created!.title,
        description: created!.description,
        location: created!.location,
        start_date: created!.start_date,
        end_date: created!.end_date,
        category: created!.category,
        created_by: created!.created_by ?? null,
      };
    }
    const events = this.seedCalendar(config.calendar_id);
    const created: CalendarEventDto = {
      id: `gcal-${crypto.randomUUID().slice(0, 8)}`,
      title: input.title,
      description: input.description ?? null,
      location: input.location ?? 'Lab Mobcomm',
      start_date: input.start_date,
      end_date: input.end_date,
      category: input.category ?? 'Agenda Lab',
      created_by: createdByAssistantId ?? null,
    };
    events.push(created);
    return created;
  }

  async updateEvent(
    config: GoogleCalendarConfig,
    eventId: string,
    input: UpsertCalendarEventInput
  ): Promise<CalendarEventDto | null> {
    if (this.db) {
      const [updated] = await this.db
        .update(calendarEvents)
        .set({
          title: input.title,
          description: input.description ?? null,
          location: input.location ?? 'Lab Mobcomm',
          start_date: input.start_date,
          end_date: input.end_date,
          category: input.category ?? 'Agenda Lab',
        })
        .where(
          and(
            eq(calendarEvents.id, eventId),
            eq(calendarEvents.calendar_id, config.calendar_id)
          )
        )
        .returning();
      if (!updated) return null;
      return {
        id: updated.id,
        title: updated.title,
        description: updated.description,
        location: updated.location,
        start_date: updated.start_date,
        end_date: updated.end_date,
        category: updated.category,
        created_by: updated.created_by ?? null,
      };
    }
    const events = this.seedCalendar(config.calendar_id);
    const idx = events.findIndex((e) => e.id === eventId);
    if (idx === -1) {
      return null;
    }
    const updated: CalendarEventDto = {
      id: eventId,
      title: input.title,
      description: input.description ?? null,
      location: input.location ?? 'Lab Mobcomm',
      start_date: input.start_date,
      end_date: input.end_date,
      category: input.category ?? 'Agenda Lab',
    };
    events[idx] = updated;
    return updated;
  }

  async deleteEvent(
    config: GoogleCalendarConfig,
    eventId: string
  ): Promise<boolean> {
    if (this.db) {
      const deleted = await this.db
        .delete(calendarEvents)
        .where(
          and(
            eq(calendarEvents.id, eventId),
            eq(calendarEvents.calendar_id, config.calendar_id)
          )
        )
        .returning({ id: calendarEvents.id });
      return deleted.length > 0;
    }
    const events = this.seedCalendar(config.calendar_id);
    const idx = events.findIndex((e) => e.id === eventId);
    if (idx === -1) {
      return false;
    }
    events.splice(idx, 1);
    return true;
  }
}

export class GoogleCalendarService {
  private readonly db: AppDatabase;
  private readonly adapter: GoogleCalendarAdapter;

  constructor(
    dbInstance: AppDatabase = getDb(),
    adapter: GoogleCalendarAdapter = new HybridGoogleCalendarAdapter(dbInstance)
  ) {
    this.db = dbInstance;
    this.adapter = adapter;
  }

  async getConfig(): Promise<GoogleCalendarConfig> {
    const rows = await this.db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, GOOGLE_CALENDAR_SETTING_KEY));

    const row = rows[0];
    if (!row) {
      return {
        calendar_id: 'mobcomm-lab-2026@telkomuniversity.ac.id',
        account_email: 'lab.mobcomm@telkomuniversity.ac.id',
        api_token: null,
      };
    }

    return decryptSettingJson<GoogleCalendarConfig>(row.encrypted_value);
  }

  async updateConfig(
    input: UpdateGoogleCalendarConfigInput,
    updatedByAssistantId: string
  ): Promise<{ config: GoogleCalendarConfig; encrypted_value: string }> {
    const nextConfig: GoogleCalendarConfig = {
      calendar_id: input.calendar_id,
      account_email: input.account_email,
      api_token: input.api_token ?? null,
    };

    const encryptedValue = encryptSettingJson(nextConfig);

    await this.db
      .insert(systemSettings)
      .values({
        key: GOOGLE_CALENDAR_SETTING_KEY,
        encrypted_value: encryptedValue,
        updated_by: updatedByAssistantId,
        updated_at: new Date(),
      })
      .onConflictDoUpdate({
        target: systemSettings.key,
        set: {
          encrypted_value: encryptedValue,
          updated_by: updatedByAssistantId,
          updated_at: new Date(),
        },
      });

    return { config: nextConfig, encrypted_value: encryptedValue };
  }

  async listEvents(): Promise<{
    config: GoogleCalendarConfig;
    events: CalendarEventDto[];
  }> {
    const config = await this.getConfig();
    const events = await this.adapter.listEvents(config);
    return { config, events };
  }

  async createEvent(
    input: UpsertCalendarEventInput,
    createdByAssistantId?: string | null
  ): Promise<CalendarEventDto> {
    const config = await this.getConfig();
    return this.adapter.createEvent(config, input, createdByAssistantId);
  }

  async updateEvent(
    eventId: string,
    input: UpsertCalendarEventInput
  ): Promise<CalendarEventDto | null> {
    const config = await this.getConfig();
    return this.adapter.updateEvent(config, eventId, input);
  }

  async deleteEvent(eventId: string): Promise<boolean> {
    const config = await this.getConfig();
    return this.adapter.deleteEvent(config, eventId);
  }
}
