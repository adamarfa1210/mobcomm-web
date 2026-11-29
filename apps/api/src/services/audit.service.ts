import {
  CreateAuditLogInputSchema,
  type CreateAuditLogInput,
} from '@mobcomm/shared';
import { eq } from 'drizzle-orm';
import { getDb, type AppDatabase } from '../db/index.js';
import { auditLogs, type AuditLogRow } from '../db/schema.js';

export class AuditLogService {
  private readonly db: AppDatabase;

  constructor(dbInstance: AppDatabase = getDb()) {
    this.db = dbInstance;
  }

  async record(input: CreateAuditLogInput): Promise<AuditLogRow> {
    const validated = CreateAuditLogInputSchema.parse(input);
    const [inserted] = await this.db
      .insert(auditLogs)
      .values({
        entity_type: validated.entity_type,
        entity_id: validated.entity_id,
        action: validated.action,
        performed_by: validated.performed_by,
        details: validated.details ?? null,
      })
      .returning();

    if (!inserted) {
      throw new Error('Failed to insert audit log entry');
    }
    return inserted;
  }

  async listByEntity(entityType: string, entityId: string): Promise<AuditLogRow[]> {
    const rows = await this.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.entity_type, entityType));
    return rows.filter((row) => row.entity_id === entityId);
  }
}
