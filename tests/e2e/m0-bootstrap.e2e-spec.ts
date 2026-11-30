import { HealthResponseSchema } from '@mobcomm/shared';
import { sql } from 'drizzle-orm';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type pg from 'pg';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app.js';
import {
  applySchemaMigrations,
  createDatabaseClient,
  type AppDatabase,
} from '../../apps/api/src/db/index.js';
import { AuditLogService } from '../../apps/api/src/services/audit.service.js';
import { SlidingWindowRateLimiter } from '../../apps/api/src/middleware/rate-limit.js';
import {
  LocalDiskStorageAdapter,
  MediaStorageService,
} from '../../apps/api/src/services/storage.service.js';

describe('M0 — Bootstrap, DB, Storage & Health E2E (Real PostgreSQL)', () => {
  const testDbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgresql://postgres:postgres@localhost:5433/erp_mobcomm_test';

  let pool: pg.Pool;
  let db: AppDatabase;
  let tempUploadDir: string;

  beforeAll(async () => {
    const client = createDatabaseClient(testDbUrl);
    pool = client.pool;
    db = client.db;
    await applySchemaMigrations(db);
    tempUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mobcomm-uploads-'));
  });

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE TABLE audit_logs RESTART IDENTITY CASCADE;`);
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
    if (tempUploadDir) {
      await fs.rm(tempUploadDir, { recursive: true, force: true });
    }
  });

  it('GET /health returns 200 OK with real PostgreSQL connection status', async () => {
    const app = createApp({ db });
    const response = await app.request('/health', { method: 'GET' });
    expect(response.status).toBe(200);

    const payload: unknown = await response.json();
    const parsed = HealthResponseSchema.parse(payload);
    expect(parsed).toEqual({
      status: 'ok',
      db: 'connected',
    });
  });

  it('persists and queries audit_logs in real PostgreSQL with pgcrypto UUIDs', async () => {
    const auditService = new AuditLogService(db);
    const created = await auditService.record({
      entity_type: 'milestone',
      entity_id: 'm0-bootstrap',
      action: 'VERIFY_E2E',
      performed_by: 'e2e:runner',
      details: { slice: 'M0b', realDb: true },
    });

    expect(created.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );
    expect(created.entity_type).toBe('milestone');
    expect(created.entity_id).toBe('m0-bootstrap');
    expect(created.action).toBe('VERIFY_E2E');
    expect(created.performed_by).toBe('e2e:runner');
    expect(created.details).toEqual({ slice: 'M0b', realDb: true });

    const rows = await auditService.listByEntity('milestone', 'm0-bootstrap');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe(created.id);
  });

  it(' rejects invalid audit_logs payload with Zod validation error', async () => {
    const auditService = new AuditLogService(db);
    await expect(
      auditService.record({
        entity_type: '',
        entity_id: 'm0',
        action: 'INVALID',
        performed_by: 'test',
      })
    ).rejects.toThrow();
  });

  it('converts PNG buffer to .webp (including 16:9 crop) and persists via LocalDiskStorageAdapter', async () => {
    const adapter = new LocalDiskStorageAdapter(tempUploadDir);
    const mediaService = new MediaStorageService(adapter);

    const samplePng = await sharp({
      create: {
        width: 800,
        height: 600,
        channels: 3,
        background: { r: 37, g: 99, b: 235 },
      },
    })
      .png()
      .toBuffer();

    const stored = await mediaService.storeAsWebp(samplePng, {
      folder: 'proker-covers',
      maxWidth: 640,
      aspectRatio16x9: true,
    });

    expect(stored.mimeType).toBe('image/webp');
    expect(stored.width).toBe(640);
    expect(stored.height).toBe(360);
    expect(stored.publicUrl).toMatch(/^\/uploads\/proker-covers\/.+\.webp$/);

    const exists = await adapter.exists(stored.relativePath);
    expect(exists).toBe(true);

    const diskBytes = await adapter.read(stored.relativePath);
    const diskMeta = await sharp(diskBytes).metadata();
    expect(diskMeta.format).toBe('webp');
    expect(diskMeta.width).toBe(640);
    expect(diskMeta.height).toBe(360);
  });

  it('rejects empty or corrupt image buffers and path traversal attempts in StorageAdapter', async () => {
    const adapter = new LocalDiskStorageAdapter(tempUploadDir);
    const mediaService = new MediaStorageService(adapter);

    await expect(mediaService.storeAsWebp(Buffer.alloc(0))).rejects.toThrow(
      /cannot be empty/i
    );
    await expect(
      mediaService.storeAsWebp(Buffer.from('not-an-image'))
    ).rejects.toThrow();

    // BUG-007: Sibling-prefix traversal & disallowed folder checks
    await expect(
      adapter.save(`..${path.sep}${path.basename(tempUploadDir)}-evil${path.sep}pwn.webp`, Buffer.from('x'))
    ).rejects.toThrow(/traversal/i);
    await expect(adapter.read('../secret.webp')).rejects.toThrow(/traversal/i);

    await expect(
      mediaService.storeAsWebp(Buffer.from('fake'), { folder: '../evil' })
    ).rejects.toThrow(/tidak diizinkan/i);
  });

  it('BUG-006 & BUG-007 security hardening: CORS allowlist, bounded rate-limiter, and safe /uploads/* route', async () => {
    const adapter = new LocalDiskStorageAdapter(tempUploadDir);
    const mediaService = new MediaStorageService(adapter);
    const app = createApp({ db, mediaService });

    // CORS rejects unknown attacker origin and permits allowlisted localhost:3000
    const evilCors = await app.request('/health', {
      method: 'GET',
      headers: { Origin: 'https://evil.example', Host: 'app.mobcomm.local' },
    });
    expect(evilCors.headers.get('access-control-allow-origin')).toBeNull();
    expect(evilCors.headers.get('x-content-type-options')).toBe('nosniff');

    const okCors = await app.request('/health', {
      method: 'GET',
      headers: { Origin: 'http://localhost:3000', Host: 'localhost:4000' },
    });
    expect(okCors.headers.get('access-control-allow-origin')).toBe(
      'http://localhost:3000'
    );

    // Rate limiter caps stored bucket count
    const limiter = new SlidingWindowRateLimiter(2, 60_000, 3);
    limiter.consume('ip-1');
    limiter.consume('ip-2');
    limiter.consume('ip-3');
    limiter.consume('ip-4');
    expect(limiter.consume('ip-1').remaining).toBe(1); // evicted ip-1 when cap reached

    // Valid WebP stored & readable via GET /uploads/<folder>/<uuid>.webp; traversal returns 404
    const samplePng = await sharp({
      create: { width: 100, height: 100, channels: 3, background: { r: 10, g: 20, b: 30 } },
    })
      .png()
      .toBuffer();
    const stored = await mediaService.storeAsWebp(samplePng, { folder: 'avatars' });

    const mediaRes = await app.request(stored.publicUrl, { method: 'GET' });
    expect(mediaRes.status).toBe(200);
    expect(mediaRes.headers.get('content-type')).toBe('image/webp');
    expect(mediaRes.headers.get('x-content-type-options')).toBe('nosniff');

    const traversalRes = await app.request('/uploads/../secret.webp', { method: 'GET' });
    expect(traversalRes.status).toBe(404);
  });
});
