const EARTH_RADIUS_METERS = 6371e3;
const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Calculates great-circle distance between two WGS84 coordinates in rounded meters.
 */
export function calculateHaversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_METERS * c);
}

/**
 * Resolves QR close timestamp from an explicit ISO datetime or agenda start_date + HH:MM (WIB +07:00).
 */
export function resolveQrExpiresAt(
  startDate: string,
  closeTime?: string,
  explicitIso?: string
): Date | null {
  if (explicitIso && explicitIso.trim().length > 0) {
    const parsed = new Date(explicitIso.trim());
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  if (!closeTime || !HHMM_REGEX.test(closeTime.trim())) {
    return null;
  }

  const datePart = startDate.trim().slice(0, 10);
  if (!DATE_ONLY_REGEX.test(datePart)) {
    return null;
  }

  const combined = new Date(`${datePart}T${closeTime.trim()}:00+07:00`);
  return Number.isNaN(combined.getTime()) ? null : combined;
}

/**
 * Evaluates on-time (HADIR) vs late (TELAT) based on initial QR expiration timestamp.
 */
export function resolveAttendanceCheckInStatus(
  now: Date,
  qrExpiresAt: Date
): 'HADIR' | 'TELAT' {
  return now.getTime() <= qrExpiresAt.getTime() ? 'HADIR' : 'TELAT';
}
