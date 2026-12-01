export interface SortableAssistantItem {
  profile_completed: boolean;
  nim: string;
  jabatan: {
    category: string;
    sort_order: number;
  };
  division: {
    sort_order: number;
  } | null;
}

/**
 * Mengurutkan daftar asisten:
 * 1. Akun yang sudah login / selesai onboarding (`profile_completed = true`) di atas,
 *    sedangkan akun `Onboarding` (`profile_completed = false`) di bawah terurut NIM menaik.
 * 2. Kelompok sudah login diurutkan dinamis mengikuti `jabatan.sort_order` (Settings -> Master Jabatan),
 *    dengan jabatan non-INTI (`KEPALA_DIVISI` / `STAFF_DIVISI`) dikelompokkan per `division.sort_order`
 *    (Settings -> Master Divisi) lalu diurutkan sesuai `jabatan.sort_order` di dalam tiap divisi.
 * 3. Tie-breaker untuk jabatan & divisi yang sama adalah NIM menaik.
 */
export function sortAssistantsByHierarchy<T extends SortableAssistantItem>(
  items: readonly T[]
): T[] {
  let minDivisionJabatanOrder = Number.MAX_SAFE_INTEGER;
  for (const item of items) {
    if (
      item.profile_completed &&
      item.jabatan.category !== 'INTI' &&
      item.jabatan.sort_order < minDivisionJabatanOrder
    ) {
      minDivisionJabatanOrder = item.jabatan.sort_order;
    }
  }

  return [...items].sort((a, b) => {
    if (a.profile_completed !== b.profile_completed) {
      return a.profile_completed ? -1 : 1;
    }
    if (!a.profile_completed && !b.profile_completed) {
      return a.nim.localeCompare(b.nim, undefined, { numeric: true });
    }

    const aIsInti = a.jabatan.category === 'INTI';
    const bIsInti = b.jabatan.category === 'INTI';
    const aPrimary = aIsInti ? a.jabatan.sort_order : minDivisionJabatanOrder;
    const bPrimary = bIsInti ? b.jabatan.sort_order : minDivisionJabatanOrder;

    if (aPrimary !== bPrimary) {
      return aPrimary - bPrimary;
    }
    if (aIsInti !== bIsInti) {
      return aIsInti ? -1 : 1;
    }

    if (!aIsInti && !bIsInti) {
      const aDivOrder = a.division?.sort_order ?? Number.MAX_SAFE_INTEGER;
      const bDivOrder = b.division?.sort_order ?? Number.MAX_SAFE_INTEGER;
      if (aDivOrder !== bDivOrder) {
        return aDivOrder - bDivOrder;
      }
      if (a.jabatan.sort_order !== b.jabatan.sort_order) {
        return a.jabatan.sort_order - b.jabatan.sort_order;
      }
    } else if (a.jabatan.sort_order !== b.jabatan.sort_order) {
      return a.jabatan.sort_order - b.jabatan.sort_order;
    }

    return a.nim.localeCompare(b.nim, undefined, { numeric: true });
  });
}

/**
 * Menghitung jumlah asisten aktif & onboarding sambil mengecualikan jabatan berlabel `exclude_from_count` (mis. Admin).
 */
export function countAssistantsExcludingAdmin(
  allAssistants: ReadonlyArray<{
    jabatan_id: string;
    status: string;
    profile_completed: boolean;
  }>,
  allJabatan: ReadonlyArray<{ id: string; exclude_from_count: boolean }>
): { activeAssistantsCount: number; onboardingAssistantsCount: number } {
  const excludedJabatanIds = new Set(
    allJabatan.filter((j) => j.exclude_from_count).map((j) => j.id)
  );
  const countableAssistants = allAssistants.filter(
    (a) => !excludedJabatanIds.has(a.jabatan_id)
  );

  return {
    activeAssistantsCount: countableAssistants.filter(
      (a) => a.status === 'Aktif'
    ).length,
    onboardingAssistantsCount: countableAssistants.filter(
      (a) => !a.profile_completed
    ).length,
  };
}
