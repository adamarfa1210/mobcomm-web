import type { AppDatabase } from '../db/index.js';
import { meetingRolePermissions } from '../db/schema.js';

export type MeetingRolePermissionsMap = Record<string, Record<string, string>>;

/**
 * Loads meeting_role_permissions grouped by meeting_role -> rule_key -> access_level.
 */
export async function getMeetingRolePermissionsMap(
  db: AppDatabase
): Promise<MeetingRolePermissionsMap> {
  const rows = await db.select().from(meetingRolePermissions);
  const map: MeetingRolePermissionsMap = {
    PEMBUAT_RAPAT: {},
    PESERTA_RAPAT: {},
  };

  for (const row of rows) {
    if (!map[row.meeting_role]) {
      map[row.meeting_role] = {};
    }
    map[row.meeting_role]![row.rule_key] = row.access_level;
  }

  return map;
}
