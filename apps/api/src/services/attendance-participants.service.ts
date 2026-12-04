import type { CalendarQrAttendanceInput } from '@mobcomm/shared';
import { and, eq, inArray } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import {
  assistants,
  jabatanPositions,
  labDivisions,
  prokerMembers,
  prokers,
} from '../db/schema.js';

export class ParticipantResolutionError extends Error {
  readonly status: 400 | 404;
  readonly code: string;

  constructor(message: string, status: 400 | 404 = 400, code = 'VALIDATION_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * Resolves unique active, onboarding-completed assistant IDs for the 4 meeting target modes.
 */
export async function resolveMeetingParticipantIds(
  db: AppDatabase,
  config: CalendarQrAttendanceInput
): Promise<{ assistantIds: string[]; scopeIds: string[] }> {
  switch (config.participant_mode) {
    case 'ALL_ACTIVE': {
      const rows = await db
        .select({ id: assistants.id })
        .from(assistants)
        .innerJoin(jabatanPositions, eq(assistants.jabatan_id, jabatanPositions.id))
        .where(
          and(
            eq(assistants.status, 'Aktif'),
            eq(assistants.profile_completed, true),
            eq(jabatanPositions.exclude_from_count, false)
          )
        );
      return {
        assistantIds: Array.from(new Set(rows.map((r) => r.id))),
        scopeIds: [],
      };
    }

    case 'PROKER_MEMBERS': {
      const prokerIds = Array.from(new Set(config.proker_ids ?? []));
      if (prokerIds.length === 0) {
        throw new ParticipantResolutionError(
          'Pilih minimal satu program kerja untuk peserta rapat'
        );
      }
      const existingProkers = await db
        .select({ id: prokers.id })
        .from(prokers)
        .where(inArray(prokers.id, prokerIds));
      if (existingProkers.length !== prokerIds.length) {
        throw new ParticipantResolutionError(
          'Terdapat program kerja yang tidak ditemukan',
          400,
          'INVALID_PROKER_SELECTION'
        );
      }

      const memberRows = await db
        .select({ assistant_id: prokerMembers.assistant_id })
        .from(prokerMembers)
        .innerJoin(assistants, eq(prokerMembers.assistant_id, assistants.id))
        .where(
          and(
            inArray(prokerMembers.proker_id, prokerIds),
            eq(assistants.status, 'Aktif'),
            eq(assistants.profile_completed, true)
          )
        );
      return {
        assistantIds: Array.from(new Set(memberRows.map((r) => r.assistant_id))),
        scopeIds: prokerIds,
      };
    }

    case 'LAB_DIVISIONS': {
      const divisionIds = Array.from(new Set(config.division_ids ?? []));
      if (divisionIds.length === 0) {
        throw new ParticipantResolutionError(
          'Pilih minimal satu divisi untuk peserta rapat'
        );
      }
      const existingDivs = await db
        .select({ id: labDivisions.id })
        .from(labDivisions)
        .where(inArray(labDivisions.id, divisionIds));
      if (existingDivs.length !== divisionIds.length) {
        throw new ParticipantResolutionError(
          'Terdapat divisi yang tidak ditemukan',
          400,
          'INVALID_DIVISION_SELECTION'
        );
      }

      const rows = await db
        .select({ id: assistants.id })
        .from(assistants)
        .where(
          and(
            inArray(assistants.division_id, divisionIds),
            eq(assistants.status, 'Aktif'),
            eq(assistants.profile_completed, true)
          )
        );
      return {
        assistantIds: Array.from(new Set(rows.map((r) => r.id))),
        scopeIds: divisionIds,
      };
    }

    case 'CUSTOM_LIST': {
      const targetIds = Array.from(new Set(config.assistant_ids ?? []));
      if (targetIds.length === 0) {
        throw new ParticipantResolutionError(
          'Pilih minimal satu asisten untuk peserta rapat'
        );
      }

      const rows = await db
        .select({ id: assistants.id })
        .from(assistants)
        .where(
          and(
            inArray(assistants.id, targetIds),
            eq(assistants.status, 'Aktif'),
            eq(assistants.profile_completed, true)
          )
        );
      if (rows.length !== targetIds.length) {
        throw new ParticipantResolutionError(
          'Semua peserta pilihan harus asisten berstatus Aktif dan sudah menyelesaikan onboarding',
          400,
          'INVALID_ASSISTANT_SELECTION'
        );
      }

      return {
        assistantIds: rows.map((r) => r.id),
        scopeIds: targetIds,
      };
    }
  }
}
