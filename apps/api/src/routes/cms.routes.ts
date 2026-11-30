import {
  UpsertCmsItemInputSchema,
  UpsertCmsSectionInputSchema,
} from '@mobcomm/shared';
import { asc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { AppDatabase } from '../db/index.js';
import { cmsItems, cmsSections } from '../db/schema.js';
import {
  requireAuth,
  requireJabatanPermission,
  type AuthenticatedContext,
} from '../middleware/auth.js';
import { requireUuidParam } from '../middleware/validate-uuid.js';
import { AuditLogService } from '../services/audit.service.js';

export function createCmsRoutes(
  db: AppDatabase
): Hono<{ Variables: { auth: AuthenticatedContext } }> {
  const router = new Hono<{ Variables: { auth: AuthenticatedContext } }>();
  const auditService = new AuditLogService(db);

  router.use('*', requireAuth(db));

  router.get(
    '/',
    requireJabatanPermission('cms.manage', ['CRUD', 'VIEW_ONLY']),
    async (c) => {
      const sections = await db
        .select()
        .from(cmsSections)
        .orderBy(asc(cmsSections.section_key));
      const items = await db
        .select()
        .from(cmsItems)
        .orderBy(asc(cmsItems.sort_order));

      const grouped = sections.map((sec) => ({
        ...sec,
        items: items.filter((it) => it.section_id === sec.id),
      }));

      return c.json({ sections: grouped }, 200);
    }
  );

  router.put(
    '/sections/:sectionKey',
    requireJabatanPermission('cms.manage', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const sectionKey = c.req.param('sectionKey');
      const body = await c.req.json().catch(() => null);
      const parsed = UpsertCmsSectionInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ?? 'Input section CMS tidak valid',
          },
          400
        );
      }

      const [upserted] = await db
        .insert(cmsSections)
        .values({
          section_key: sectionKey,
          title: parsed.data.title,
          subtitle: parsed.data.subtitle ?? null,
          banner_url: parsed.data.banner_url ?? null,
          content_json: parsed.data.content_json ?? null,
          updated_by: auth.assistant.id,
          updated_at: new Date(),
        })
        .onConflictDoUpdate({
          target: cmsSections.section_key,
          set: {
            title: parsed.data.title,
            subtitle: parsed.data.subtitle ?? null,
            banner_url: parsed.data.banner_url ?? null,
            content_json: parsed.data.content_json ?? null,
            updated_by: auth.assistant.id,
            updated_at: new Date(),
          },
        })
        .returning();

      await auditService.record({
        entity_type: 'cms_section',
        entity_id: sectionKey,
        action: 'UPSERT_CMS_SECTION',
        performed_by: auth.assistant.nim,
        details: { title: parsed.data.title },
      });

      return c.json({ section: upserted }, 200);
    }
  );

  router.post(
    '/sections/:sectionKey/items',
    requireJabatanPermission('cms.manage', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const sectionKey = c.req.param('sectionKey');
      const body = await c.req.json().catch(() => null);
      const parsed = UpsertCmsItemInputSchema.safeParse(body);

      if (!parsed.success) {
        return c.json(
          {
            error: 'VALIDATION_ERROR',
            message:
              parsed.error.issues[0]?.message ?? 'Input item CMS tidak valid',
          },
          400
        );
      }

      const secRows = await db
        .select()
        .from(cmsSections)
        .where(eq(cmsSections.section_key, sectionKey));
      const section = secRows[0];

      if (!section) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Section CMS tidak ditemukan' },
          404
        );
      }

      const [created] = await db
        .insert(cmsItems)
        .values({
          section_id: section.id,
          title: parsed.data.title,
          description: parsed.data.description ?? null,
          image_url: parsed.data.image_url ?? null,
          link_url: parsed.data.link_url ?? null,
          sort_order: parsed.data.sort_order ?? 0,
        })
        .returning();

      await auditService.record({
        entity_type: 'cms_item',
        entity_id: created?.id ?? sectionKey,
        action: 'CREATE_CMS_ITEM',
        performed_by: auth.assistant.nim,
        details: { section_key: sectionKey, title: parsed.data.title },
      });

      return c.json({ item: created }, 201);
    }
  );

  router.delete(
    '/items/:itemId',
    requireUuidParam('itemId'),
    requireJabatanPermission('cms.manage', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const itemId = c.req.param('itemId');
      const deleted = await db
        .delete(cmsItems)
        .where(eq(cmsItems.id, itemId))
        .returning();
      if (!deleted[0]) {
        return c.json(
          { error: 'NOT_FOUND', message: 'Item CMS tidak ditemukan' },
          404
        );
      }
      await auditService.record({
        entity_type: 'cms_item',
        entity_id: itemId,
        action: 'DELETE_CMS_ITEM',
        performed_by: auth.assistant.nim,
        details: { title: deleted[0].title },
      });
      return c.json({ status: 'deleted' }, 200);
    }
  );

  router.post(
    '/revalidate',
    requireJabatanPermission('cms.manage', ['CRUD']),
    async (c) => {
      const auth = c.get('auth');
      const revalidatedAt = new Date().toISOString();

      await auditService.record({
        entity_type: 'cms_webhook',
        entity_id: 'public-profile-web',
        action: 'CMS_REVALIDATE',
        performed_by: auth.assistant.nim,
        details: { revalidated_at: revalidatedAt },
      });

      return c.json(
        {
          status: 'revalidated',
          target: 'web-profile-publik',
          revalidated_at: revalidatedAt,
        },
        200
      );
    }
  );

  return router;
}
