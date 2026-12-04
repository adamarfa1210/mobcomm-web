import { Hono } from 'hono';
import type { AppDatabase } from '../db/index.js';
import { requireAuth, type AuthenticatedContext } from '../middleware/auth.js';
import { SlidingWindowRateLimiter } from '../middleware/rate-limit.js';
import { AuditLogService } from '../services/audit.service.js';
import {
  ALLOWED_MEDIA_FOLDERS,
  MAX_MEDIA_UPLOAD_BYTES,
  MediaStorageService,
} from '../services/storage.service.js';

export function createMediaRoutes(
  db: AppDatabase,
  mediaService: MediaStorageService = new MediaStorageService()
): Hono<{ Variables: { auth: AuthenticatedContext } }> {
  const router = new Hono<{ Variables: { auth: AuthenticatedContext } }>();
  const uploadRateLimiter = new SlidingWindowRateLimiter(20, 60_000);
  const auditService = new AuditLogService(db);

  router.post('/upload', requireAuth(db), async (c) => {
    const auth = c.get('auth');
    const rateResult = uploadRateLimiter.consume(`upload:${auth.assistant.id}`);
    if (!rateResult.allowed) {
      return c.json(
        {
          error: 'RATE_LIMITED',
          message: `Terlalu banyak unggahan media. Coba lagi dalam ${rateResult.retryAfterSeconds} detik.`,
        },
        429
      );
    }
    const contentType = c.req.header('content-type') ?? '';

    let buffer: Buffer | null = null;
    let folder = 'general';
    let aspectRatio16x9 = false;

    if (contentType.includes('multipart/form-data')) {
      const formData = await c.req.formData().catch(() => null);
      const file = formData?.get('file');
      if (file instanceof File) {
        if (file.size > MAX_MEDIA_UPLOAD_BYTES) {
          return c.json(
            {
              error: 'PAYLOAD_TOO_LARGE',
              message: 'Ukuran file maksimal 5 MB',
            },
            413
          );
        }
        const arrayBuf = await file.arrayBuffer();
        buffer = Buffer.from(arrayBuf);
      }
      const folderField = formData?.get('folder');
      if (typeof folderField === 'string' && folderField.trim()) {
        folder = folderField.trim();
      }
      const ratioField = formData?.get('aspectRatio16x9');
      if (ratioField === 'true') {
        aspectRatio16x9 = true;
      }
    } else {
      const body = (await c.req.json().catch(() => null)) as {
        dataBase64?: string;
        folder?: string;
        aspectRatio16x9?: boolean;
      } | null;

      if (body?.dataBase64) {
        const cleaned = body.dataBase64.replace(/^data:image\/\w+;base64,/, '');
        if (cleaned.length > Math.ceil((MAX_MEDIA_UPLOAD_BYTES * 4) / 3) + 16) {
          return c.json(
            {
              error: 'PAYLOAD_TOO_LARGE',
              message: 'Ukuran file maksimal 5 MB',
            },
            413
          );
        }
        buffer = Buffer.from(cleaned, 'base64');
      }
      if (body?.folder) {
        folder = body.folder.trim();
      }
      if (body?.aspectRatio16x9) {
        aspectRatio16x9 = Boolean(body.aspectRatio16x9);
      }
    }

    if (!ALLOWED_MEDIA_FOLDERS.has(folder as never)) {
      return c.json(
        {
          error: 'INVALID_FOLDER',
          message: 'Folder media tidak diizinkan',
        },
        400
      );
    }

    if (!buffer || buffer.byteLength === 0) {
      return c.json(
        {
          error: 'VALIDATION_ERROR',
          message: 'File gambar tidak ditemukan atau kosong',
        },
        400
      );
    }

    if (buffer.byteLength > MAX_MEDIA_UPLOAD_BYTES) {
      return c.json(
        {
          error: 'PAYLOAD_TOO_LARGE',
          message: 'Ukuran file maksimal 5 MB',
        },
        413
      );
    }

    try {
      const stored = await mediaService.storeAsWebp(buffer, {
        folder,
        aspectRatio16x9,
      });
      if (folder === 'attendance-selfies') {
        await auditService.record({
          entity_type: 'attendance_selfie',
          entity_id: stored.publicUrl,
          action: 'UPLOAD_ATTENDANCE_SELFIE',
          performed_by: auth.assistant.id,
        });
      }
      return c.json({ media: stored }, 201);
    } catch (err) {
      return c.json(
        {
          error: 'INVALID_IMAGE',
          message:
            err instanceof Error ? err.message : 'Format gambar tidak didukung',
        },
        400
      );
    }
  });

  return router;
}
