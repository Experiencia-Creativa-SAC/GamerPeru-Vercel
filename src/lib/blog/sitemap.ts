import "server-only";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { unstable_cache } from "next/cache";
import { db } from "@/db";
import { blogArticles, blogArticleRevisions } from "@/db/schema";
import { BLOG_SITEMAP_TAG } from "./cache";

export const readBlogSitemap = unstable_cache(
  async () => {
    const rows = await db
      .select({ slug: blogArticles.slug, updatedAt: blogArticleRevisions.publishedAt })
      .from(blogArticles)
      .innerJoin(
        blogArticleRevisions,
        eq(blogArticleRevisions.id, blogArticles.publishedRevisionId)
      )
      .where(and(eq(blogArticles.status, "PUBLISHED"), isNotNull(blogArticleRevisions.publishedAt)))
      .orderBy(desc(blogArticles.firstPublishedAt), desc(blogArticles.id));
    return rows.map(({ slug, updatedAt }) => ({ slug, updatedAt: updatedAt!.toISOString() }));
  },
  ["blog:sitemap"],
  { tags: [BLOG_SITEMAP_TAG], revalidate: 3600 }
);
