import {
  ReorderNewsInputSchema,
  UpsertNewsArticleInputSchema,
} from '@mobcomm/shared';
import { asc, desc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import crypto from 'node:crypto';
import type { AppDatabase } from '../db/index.js';
import { assistants, newsArticles } from '../db/schema.js';
import {
  requireAuth,
  requireJabatanPermission,
  type AuthenticatedContext,
} from '../middleware/auth.js';
import { requireUuidParam } from '../middleware/validate-uuid.js';
import { AuditLogService } from '../services/audit.service.js';
import type { NotificationService } from '../services/notification.service.js';

function slugifyTitle(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  return `${base || 'berita'}-${crypto.randomUUID().slice(0, 6)}`;
}

export function createNewsRoutes(
  db: AppDatabase,
  notificationService?: NotificationService
): Hono<{ Variables: { auth: AuthenticatedContext } }> {
  const router = new Hono<{ Variables: { auth: AuthenticatedContext } }>();
  const auditService = new AuditLogService(db);

  router.use('*', requireAuth(db));

  router.get('/', async (c) => {
    const auth = c.get('auth');
    const canManageNews = auth.permissions['berita.kelola'] === 'CRUD';
    const filter = (c.req.query('filter') ?? 'ALL').trim().toUpperCase();

    const rows = await db
      .select()
      .from(newsArticles)
      .orderBy(asc(newsArticles.sort_order), desc(newsArticles.created_at));

    const allAssistants = await db.select().from(assistants);
    const authorMap = new Map(
      allAssistants.map((a) => [a.id, a.full_name ?? a.nim])
    );

    const filtered = rows
      .filter((art) => {
        if (!canManageNews && !art.is_published) {
          return false;
        }
        if (filter === 'FEATURED') return art.is_featured;
        if (filter === 'INTERNAL') {
          return (
            art.target_audience === 'INTERNAL' || art.target_audience === 'BOTH'
          );
        }
        if (filter === 'PUBLIC') {
          return (
            art.target_audience === 'PUBLIC' || art.target_audience === 'BOTH'
          );
        }
        return true;
      })
      .map((art) => ({
        ...art,
        author_name: authorMap.get(art.created_by) ?? 'Redaksi Mobcomm',
      }));

    return c.json({ articles: filtered }, 200);
  });

  // 15Y-A / 15Y-B: Create News Article
  router.post(
    '/',
    requireJabatanPermission('berita.kelola', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const body = await c.req.json().catch(() => null);
      const parsed = UpsertNewsArticleInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ?? 'Input artikel tidak valid',
          },
          400
        );
      }

      const existing = await db
        .select()
        .from(newsArticles)
        .orderBy(desc(newsArticles.sort_order));
      const nextSortOrder = (existing[0]?.sort_order ?? 0) + 1;

      const [created] = await db
        .insert(newsArticles)
        .values({
          title: parsed.data.title,
          slug: slugifyTitle(parsed.data.title),
          category: parsed.data.category,
          content: parsed.data.content,
          cover_url: parsed.data.cover_url ?? null,
          target_audience: parsed.data.target_audience,
          is_featured: parsed.data.is_featured,
          is_published: parsed.data.is_published,
          sort_order: nextSortOrder,
          created_by: auth.assistant.id,
        })
        .returning();

      await auditService.record({
        entity_type: 'news_article',
        entity_id: created?.id ?? 'new',
        action: 'CREATE_NEWS_ARTICLE',
        performed_by: auth.assistant.nim,
        details: {
          title: parsed.data.title,
          target_audience: parsed.data.target_audience,
        },
      });

      if (
        notificationService &&
        created &&
        created.is_published &&
        (created.target_audience === 'INTERNAL' ||
          created.target_audience === 'BOTH')
      ) {
        await notificationService.dispatchToAllActiveAssistants({
          eventKey: 'news.internal_published',
          title: created.is_featured
            ? 'Berita Prioritas Baru'
            : 'Berita Internal Baru',
          body: created.title,
          actionUrl: '/berita',
          entityType: 'news_article',
          entityId: created.id,
          actorAssistantId: auth.assistant.id,
          forcePushOff: !created.is_featured,
        });
      }

      return c.json({ article: created }, 201);
    }
  );

  // 15Y-A / 15Y-B: Update News Article
  router.patch(
    '/:id',
    requireUuidParam('id'),
    requireJabatanPermission('berita.kelola', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const articleId = c.req.param('id');
      const body = await c.req.json().catch(() => null);
      const parsed = UpsertNewsArticleInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ?? 'Input artikel tidak valid',
          },
          400
        );
      }

      const existing = await db
        .select()
        .from(newsArticles)
        .where(eq(newsArticles.id, articleId));

      if (!existing[0]) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Artikel berita tidak ditemukan' },
          404
        );
      }

      const [updated] = await db
        .update(newsArticles)
        .set({
          title: parsed.data.title,
          category: parsed.data.category,
          content: parsed.data.content,
          cover_url:
            parsed.data.cover_url !== undefined
              ? parsed.data.cover_url
              : existing[0].cover_url,
          target_audience: parsed.data.target_audience,
          is_featured: parsed.data.is_featured,
          is_published: parsed.data.is_published,
        })
        .where(eq(newsArticles.id, articleId))
        .returning();

      await auditService.record({
        entity_type: 'news_article',
        entity_id: articleId,
        action: 'UPDATE_NEWS_ARTICLE',
        performed_by: auth.assistant.nim,
        details: { title: updated?.title ?? parsed.data.title },
      });

      if (
        notificationService &&
        updated &&
        !existing[0].is_published &&
        updated.is_published &&
        (updated.target_audience === 'INTERNAL' ||
          updated.target_audience === 'BOTH')
      ) {
        await notificationService.dispatchToAllActiveAssistants({
          eventKey: 'news.internal_published',
          title: updated.is_featured
            ? 'Berita Prioritas Baru'
            : 'Berita Internal Baru',
          body: updated.title,
          actionUrl: '/berita',
          entityType: 'news_article',
          entityId: updated.id,
          actorAssistantId: auth.assistant.id,
          forcePushOff: !updated.is_featured,
        });
      }

      return c.json({ article: updated }, 200);
    }
  );

  // 13: Reorder Priority (UP / DOWN)
  router.patch(
    '/:id/reorder',
    requireUuidParam('id'),
    requireJabatanPermission('berita.kelola', ['CRUD']),
    async (c) => {
      const articleId = c.req.param('id');
      const body = await c.req.json().catch(() => null);
      const parsed = ReorderNewsInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          { error: 'VALIDATION_ERROR', message: 'Arah urutan tidak valid' },
          400
        );
      }

      const result = await db.transaction(async (tx) => {
        const ordered = await tx
          .select()
          .from(newsArticles)
          .orderBy(asc(newsArticles.sort_order), desc(newsArticles.created_at));

        const currentIndex = ordered.findIndex((a) => a.id === articleId);
        if (currentIndex === -1) {
          return { notFound: true as const };
        }

        const swapIndex =
          parsed.data.direction === 'UP' ? currentIndex - 1 : currentIndex + 1;

        if (swapIndex >= 0 && swapIndex < ordered.length) {
          const nextOrder = [...ordered];
          const currentItem = nextOrder[currentIndex]!;
          nextOrder[currentIndex] = nextOrder[swapIndex]!;
          nextOrder[swapIndex] = currentItem;

          for (let idx = 0; idx < nextOrder.length; idx += 1) {
            await tx
              .update(newsArticles)
              .set({ sort_order: idx + 1 })
              .where(eq(newsArticles.id, nextOrder[idx]!.id));
          }
        }

        const refreshed = await tx
          .select()
          .from(newsArticles)
          .orderBy(asc(newsArticles.sort_order), desc(newsArticles.created_at));
        return { notFound: false as const, articles: refreshed };
      });

      if (result.notFound) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Artikel berita tidak ditemukan' },
          404
        );
      }

      return c.json({ articles: result.articles }, 200);
    }
  );

  // 15Z: Delete News Article
  router.delete(
    '/:id',
    requireUuidParam('id'),
    requireJabatanPermission('berita.kelola', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const articleId = c.req.param('id');

      const existing = await db
        .select()
        .from(newsArticles)
        .where(eq(newsArticles.id, articleId));

      if (!existing[0]) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Artikel berita tidak ditemukan' },
          404
        );
      }

      await db.delete(newsArticles).where(eq(newsArticles.id, articleId));

      await auditService.record({
        entity_type: 'news_article',
        entity_id: articleId,
        action: 'DELETE_NEWS_ARTICLE',
        performed_by: auth.assistant.nim,
        details: { deleted_title: existing[0].title },
      });

      return c.json({ status: 'deleted' }, 200);
    }
  );

  return router;
}
