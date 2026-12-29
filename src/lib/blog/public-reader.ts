import "server-only";
import { and, asc, desc, eq, ilike, inArray, isNotNull, ne, or } from "drizzle-orm";
import { unstable_cache } from "next/cache";
import { cache } from "react";
import { db } from "@/db";
import { blogArticles, blogArticleRevisions, blogRevisionMedia, mediaAssets } from "@/db/schema";
import { reusableLibraryAsset } from "@/lib/admin/media/references";
import { cacheCatalogQuery } from "@/lib/catalog/catalog-cache";
import { readComparisonProducts } from "@/lib/catalog/product-comparison-reader";
import { resolvePublicMediaUrl } from "@/lib/media/resolve-public-media-url";
import { BLOG_INDEX_TAG, blogArticleTag, blogCategoryTag } from "./cache";
import type { BlogCategory } from "./categories";
import { blogSlugSchema, type BlogBlock, type BlogProductReference } from "./contract";
import { BLOG_MAX_PAGE, BLOG_MAX_SEARCH_PAGE, BLOG_PAGE_SIZE, parseBlogSearch } from "./paths";
import { readPublishedBlogArticle } from "./service";

const published = and(
  eq(blogArticles.status, "PUBLISHED"),
  isNotNull(blogArticleRevisions.publishedAt)
);
const newest = [desc(blogArticles.firstPublishedAt), desc(blogArticles.id)] as const;

function summaries() {
  return db
    .select({
      slug: blogArticles.slug,
      title: blogArticleRevisions.title,
      summary: blogArticleRevisions.summary,
      category: blogArticleRevisions.category,
      author: blogArticleRevisions.authorName,
      publishedAt: blogArticles.firstPublishedAt,
      coverAlt: blogArticleRevisions.coverAlt,
      coverKey: mediaAssets.objectKey,
    })
    .from(blogArticles)
    .innerJoin(blogArticleRevisions, eq(blogArticleRevisions.id, blogArticles.publishedRevisionId))
    .leftJoin(
      mediaAssets,
      and(
        eq(mediaAssets.id, blogArticleRevisions.coverMediaId),
        eq(mediaAssets.mediaType, "IMAGE"),
        reusableLibraryAsset
      )
    );
}

function card({ coverKey, publishedAt, ...row }: Awaited<ReturnType<typeof summaries>>[number]) {
  return {
    ...row,
    publishedAt: publishedAt!.toISOString(),
    imageUrl: resolvePublicMediaUrl(coverKey),
  };
}

export type BlogCard = ReturnType<typeof card>;
export const readBlogHome = cache((page: number) =>
  unstable_cache(
    async () => {
      const [feature] = await summaries()
        .where(published)
        .orderBy(asc(blogArticleRevisions.featuredPosition), ...newest)
        .limit(1);
      const rows = feature
        ? await summaries()
            .where(and(published, ne(blogArticles.slug, feature.slug)))
            .orderBy(...newest)
            .limit(BLOG_PAGE_SIZE + 1)
            .offset((page - 1) * BLOG_PAGE_SIZE)
        : [];
      return {
        featured: page === 1 && feature ? card(feature) : null,
        cards: rows.slice(0, BLOG_PAGE_SIZE).map(card),
        hasNext: page < BLOG_MAX_PAGE && rows.length > BLOG_PAGE_SIZE,
      };
    },
    ["blog:home", String(page)],
    { tags: [BLOG_INDEX_TAG], revalidate: 3600 }
  )()
);

export const readBlogCategory = cache((category: BlogCategory, page: number) =>
  unstable_cache(
    async () => {
      const rows = await summaries()
        .where(and(published, eq(blogArticleRevisions.category, category)))
        .orderBy(...newest)
        .limit(BLOG_PAGE_SIZE + 1)
        .offset((page - 1) * BLOG_PAGE_SIZE);
      return {
        featured: null,
        cards: rows.slice(0, BLOG_PAGE_SIZE).map(card),
        hasNext: page < BLOG_MAX_PAGE && rows.length > BLOG_PAGE_SIZE,
      };
    },
    ["blog:category", category, String(page)],
    { tags: [blogCategoryTag(category)], revalidate: 3600 }
  )()
);

export function readRelatedBlogArticles(category: BlogCategory, slug: string) {
  return unstable_cache(
    async () =>
      (
        await summaries()
          .where(
            and(published, eq(blogArticleRevisions.category, category), ne(blogArticles.slug, slug))
          )
          .orderBy(...newest)
          .limit(3)
      ).map(card),
    ["blog:related", category, slug],
    { tags: [blogCategoryTag(category)], revalidate: 3600 }
  )();
}

export async function searchPublishedBlog(rawQuery: string, page: number) {
  const query = parseBlogSearch(rawQuery);
  if (!query || !Number.isInteger(page) || page < 1 || page > BLOG_MAX_SEARCH_PAGE)
    return { cards: [], hasNext: false };
  // Uncached free text. Restrict candidate IDs before matching and escape SQL wildcard literals.
  const recent = db
    .select({ id: blogArticles.id })
    .from(blogArticles)
    .where(eq(blogArticles.status, "PUBLISHED"))
    .orderBy(...newest)
    .limit(1000);
  const term = "%" + query.replace(/[\\%_]/g, "\\$&") + "%";
  const rows = await summaries()
    .where(
      and(
        published,
        inArray(blogArticles.id, recent),
        or(ilike(blogArticleRevisions.title, term), ilike(blogArticleRevisions.summary, term))
      )
    )
    .orderBy(...newest)
    .limit(BLOG_PAGE_SIZE + 1)
    .offset((page - 1) * BLOG_PAGE_SIZE);
  return {
    cards: rows.slice(0, BLOG_PAGE_SIZE).map(card),
    hasNext: page < BLOG_MAX_SEARCH_PAGE && rows.length > BLOG_PAGE_SIZE,
  };
}

export const readBlogArticle = cache(async (slug: string) => {
  const parsed = blogSlugSchema.safeParse(slug);
  if (!parsed.success || parsed.data !== slug) return null;
  return unstable_cache(
    async () => {
      const article = await readPublishedBlogArticle(slug);
      if (!article) return null;
      const { revisionId, coverMediaId, coverAlt, coverCaption, ...document } = article;
      const bodyImageIds = db
        .select({ id: blogRevisionMedia.mediaAssetId })
        .from(blogRevisionMedia)
        .where(eq(blogRevisionMedia.revisionId, revisionId));
      const images = await db
        .select({ id: mediaAssets.id, key: mediaAssets.objectKey })
        .from(mediaAssets)
        .where(
          and(
            or(
              coverMediaId ? eq(mediaAssets.id, coverMediaId) : undefined,
              inArray(mediaAssets.id, bodyImageIds)
            ),
            eq(mediaAssets.mediaType, "IMAGE"),
            reusableLibraryAsset
          )
        );
      return {
        ...document,
        cover:
          coverMediaId && coverAlt
            ? { assetId: coverMediaId, alt: coverAlt, caption: coverCaption ?? undefined }
            : null,
        firstPublishedAt: article.firstPublishedAt!.toISOString(),
        updatedAt: article.updatedAt!.toISOString(),
        media: images.map(({ id, key }) => ({ id, url: resolvePublicMediaUrl(key) })),
      };
    },
    ["blog:article", slug],
    { tags: [blogArticleTag(slug)], revalidate: 3600 }
  )();
});

const cachedProducts = cacheCatalogQuery("blog-related-products", readComparisonProducts);

export function readBlogCatalog(article: {
  relatedProducts: BlogProductReference[];
  blocks: BlogBlock[];
}) {
  const ids = new Set(article.relatedProducts.map(({ productId }) => productId));
  for (const block of article.blocks)
    if (block.type === "comparison") for (const model of block.models) ids.add(model.productId);
  return ids.size ? cachedProducts([...ids].sort()) : Promise.resolve([]);
}
