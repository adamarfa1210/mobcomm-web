import { describe, expect, it } from 'vitest';
import {
  calculateHaversineDistanceMeters,
  resolveAttendanceCheckInStatus,
  resolveQrExpiresAt,
} from '../../apps/api/src/lib/attendance-geo.js';

describe('M19 — Attendance Geo & QR Time Boundaries', () => {
  it('calculates Haversine distance accurately for TULT and Tel-U coordinates', () => {
    const tultLat = -6.969282;
    const tultLng = 107.628157;

    expect(
      calculateHaversineDistanceMeters(tultLat, tultLng, tultLat, tultLng)
    ).toBe(0);

    // ~55m north of TULT (inside 100m radius)
    const insideDist = calculateHaversineDistanceMeters(
      -6.968782,
      tultLng,
      tultLat,
      tultLng
    );
    expect(insideDist).toBeGreaterThan(40);
    expect(insideDist).toBeLessThanOrEqual(100);

    // Tel-U main area (~520m from TULT, outside TULT 100m radius)
    const teluDist = calculateHaversineDistanceMeters(
      -6.9734163,
      107.630406,
      tultLat,
      tultLng
    );
    expect(teluDist).toBeGreaterThan(100);
    expect(teluDist).toBeLessThan(650);
  });

  it('resolves QR expiration from start_date + HH:MM (WIB +07:00) or explicit ISO', () => {
    const wibResolved = resolveQrExpiresAt('2026-12-05', '19:15');
    expect(wibResolved).not.toBeNull();
    expect(wibResolved!.toISOString()).toBe('2026-12-05T12:15:00.000Z');

    const isoResolved = resolveQrExpiresAt(
      '2026-12-05',
      undefined,
      '2026-12-05T13:30:00.000Z'
    );
    expect(isoResolved).not.toBeNull();
    expect(isoResolved!.toISOString()).toBe('2026-12-05T13:30:00.000Z');

    expect(resolveQrExpiresAt('2026-12-05', '25:99')).toBeNull();
    expect(resolveQrExpiresAt('invalid-date', '19:00')).toBeNull();
    expect(resolveQrExpiresAt('2026-12-05')).toBeNull();
  });

  it('evaluates HADIR up to qr_expires_at inclusive and TELAT strictly after', () => {
    const expiresAt = new Date('2026-12-05T12:15:00.000Z');
    expect(
      resolveAttendanceCheckInStatus(new Date('2026-12-05T12:14:59.000Z'), expiresAt)
    ).toBe('HADIR');
    expect(
      resolveAttendanceCheckInStatus(new Date('2026-12-05T12:15:00.000Z'), expiresAt)
    ).toBe('HADIR');
    expect(
      resolveAttendanceCheckInStatus(new Date('2026-12-05T12:15:00.001Z'), expiresAt)
    ).toBe('TELAT');
  });
});
