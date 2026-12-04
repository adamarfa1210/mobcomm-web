import { eq } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import { jabatanPermissions } from '../db/schema.js';

export interface JabatanIdentityLike {
  name: string;
  is_system?: boolean;
  exclude_from_count?: boolean;
}

const PRIVILEGED_RULE_LEVELS: Record<string, string[]> = {
  'settings.access': ['ALLOWED'],
  'master.asisten_admin': ['ALLOWED'],
  'master.jabatan': ['CRUD'],
  'notifikasi.settings': ['ALLOWED'],
};

/**
 * Returns true strictly for the seeded system Admin jabatan (not Koordinator/Bendahara INTI roles).
 */
export function isProtectedAdminJabatan(
  jabatan: JabatanIdentityLike | null | undefined
): boolean {
  if (!jabatan) return false;
  return (
    Boolean(jabatan.is_system) &&
    (Boolean(jabatan.exclude_from_count) ||
      jabatan.name.trim().toLowerCase() === 'admin')
  );
}

/**
 * Prevents a non-Admin actor from assigning a jabatan that grants sensitive permissions the actor lacks.
 */
export async function grantsPrivilegesAboveActor(
  db: AppDatabase,
  targetJabatanId: string,
  actorPermissions: Record<string, string>
): Promise<boolean> {
  const targetPerms = await db
    .select()
    .from(jabatanPermissions)
    .where(eq(jabatanPermissions.jabatan_id, targetJabatanId));

  for (const perm of targetPerms) {
    const elevatedLevels = PRIVILEGED_RULE_LEVELS[perm.rule_key];
    if (!elevatedLevels || !elevatedLevels.includes(perm.access_level)) {
      continue;
    }
    const actorLevel = actorPermissions[perm.rule_key];
    if (!actorLevel || !elevatedLevels.includes(actorLevel)) {
      return true;
    }
  }
  return false;
}
