import { asc, desc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { AppDatabase } from '../db/index.js';
import { cmsItems, cmsSections, newsArticles } from '../db/schema.js';

export function createPublicRoutes(db: AppDatabase): Hono {
  const router = new Hono();

  router.get('/news', async (c) => {
    const rows = await db
      .select()
      .from(newsArticles)
      .where(eq(newsArticles.is_published, true))
      .orderBy(asc(newsArticles.sort_order), desc(newsArticles.created_at));

    const publicArticles = rows.filter(
      (art) =>
        art.target_audience === 'PUBLIC' || art.target_audience === 'BOTH'
    );

    return c.json({ articles: publicArticles }, 200);
  });

  router.get('/cms', async (c) => {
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
  });

  return router;
}
