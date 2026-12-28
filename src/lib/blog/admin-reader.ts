import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  blogArticles,
  blogArticleRevisions,
  blogRevisionProducts,
  brands,
  categories,
  mediaAssets,
  products,
} from "@/db/schema";
import { reusableLibraryAsset } from "@/lib/admin/media/references";
import { requirePermission } from "@/lib/auth/rbac";
import { readComparisonProducts } from "@/lib/catalog/product-comparison-reader";
import type { ComparisonProduct } from "@/lib/catalog/product-comparison";
import { resolvePublicMediaUrl } from "@/lib/media/resolve-public-media-url";
import { BLOG_CATEGORIES } from "./categories";
import type { BlogDocument } from "./contract";

type Status = (typeof blogArticles.$inferSelect)["status"];
export const BLOG_LIST_SIZE = 16;

const listFilters = z.object({
  category: z.enum(BLOG_CATEGORIES).optional().catch(undefined),
  status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(500).default(1).catch(1),
});

export async function listBlogArticles(filters: unknown) {
  await requirePermission("blog:edit");
  const f = listFilters.parse(filters);
  const rows = await db
    .select({
      id: blogArticles.id,
      slug: blogArticles.slug,
      status: blogArticles.status,
      hasDraft: sql<boolean>`${blogArticles.draftRevisionId} IS NOT NULL`,
      title: blogArticleRevisions.title,
      category: blogArticleRevisions.category,
      author: blogArticleRevisions.authorName,
      touchedAt: blogArticleRevisions.createdAt,
    })
    .from(blogArticles)
    .innerJoin(
      blogArticleRevisions,
      eq(
        blogArticleRevisions.id,
        sql`COALESCE(${blogArticles.draftRevisionId}, ${blogArticles.publishedRevisionId})`
      )
    )
    .where(
      and(
        f.category ? eq(blogArticleRevisions.category, f.category) : undefined,
        f.status ? eq(blogArticles.status, f.status) : undefined
      )
    )
    .orderBy(sql`${blogArticleRevisions.createdAt} DESC`, asc(blogArticles.id))
    .limit(BLOG_LIST_SIZE + 1)
    .offset((f.page - 1) * BLOG_LIST_SIZE);
  return { filters: f, rows: rows.slice(0, BLOG_LIST_SIZE), hasNext: rows.length > BLOG_LIST_SIZE };
}

export interface BlogProductOption {
  id: string;
  name: string;
  status: Status;
  visibleInCatalog: boolean;
  categoryId: string | null;
  variants: {
    id: string;
    title: string;
    inStock: boolean;
    priceCents: number;
    values: Record<string, string>;
  }[];
  fields: ComparisonProduct["fields"];
}

export interface BlogMediaOption {
  id: string;
  name: string;
  url: string | null;
}

async function productOptions(
  rows: { id: string; name: string; status: Status }[]
): Promise<BlogProductOption[]> {
  if (!rows.length) return [];
  const eligible = new Map(
    (await readComparisonProducts(rows.map(({ id }) => id))).map((x) => [x.id, x])
  );
  return rows.map((row) => {
    const product = eligible.get(row.id);
    return {
      ...row,
      visibleInCatalog: Boolean(product?.variants.length),
      categoryId: product?.categoryId ?? null,
      variants:
        product?.variants.map(({ id, title, inStock, priceCents, values }) => ({
          id,
          title,
          inStock,
          priceCents,
          values,
        })) ?? [],
      fields: product?.fields ?? [],
    };
  });
}

export async function searchBlogProducts(rawQuery: unknown) {
  await requirePermission("blog:edit");
  const query = z.string().trim().max(100).parse(rawQuery);
  const pattern = "%" + query.replace(/[\\%_]/g, "\\$&") + "%";
  const rows = await db
    .select({ id: products.id, name: products.name, status: products.status })
    .from(products)
    .innerJoin(brands, eq(brands.id, products.brandId))
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(
      and(
        eq(products.status, "PUBLISHED"),
        eq(brands.status, "PUBLISHED"),
        eq(categories.status, "PUBLISHED"),
        sql`EXISTS (
        SELECT 1 FROM product_variants v WHERE v.product_id = ${products.id} AND v.status = 'ACTIVE'
      )`,
        query
          ? sql`(${products.name} ILIKE ${pattern} OR ${products.slug} ILIKE ${pattern}
        OR EXISTS (SELECT 1 FROM product_variants v
          WHERE v.product_id = ${products.id} AND v.status = 'ACTIVE' AND v.sku ILIKE ${pattern}))`
          : undefined
      )
    )
    .orderBy(asc(products.name), asc(products.id))
    .limit(14);
  return (await productOptions(rows)).filter((product) => product.visibleInCatalog);
}

export interface BlogEditorSnapshot {
  articleId: string;
  slug: string;
  version: number;
  status: Status;
  published: boolean;
  hasDraft: boolean;
  revisionId: string;
  document: BlogDocument;
  products: BlogProductOption[];
  media: BlogMediaOption[];
}

export async function readBlogEditor(rawId: string): Promise<BlogEditorSnapshot | null> {
  await requirePermission("blog:edit");
  const articleId = z.string().uuid().parse(rawId);
  const [row] = await db
    .select({ item: blogArticles, revision: blogArticleRevisions })
    .from(blogArticles)
    .innerJoin(
      blogArticleRevisions,
      eq(
        blogArticleRevisions.id,
        sql`COALESCE(${blogArticles.draftRevisionId}, ${blogArticles.publishedRevisionId})`
      )
    )
    .where(eq(blogArticles.id, articleId));
  if (!row) return null;
  const { item, revision } = row;
  const cover =
    revision.coverMediaId && revision.coverAlt
      ? {
          assetId: revision.coverMediaId,
          alt: revision.coverAlt,
          ...(revision.coverCaption ? { caption: revision.coverCaption } : {}),
        }
      : null;
  const mediaIds = [
    ...new Set([
      ...(cover ? [cover.assetId] : []),
      ...revision.blocks.flatMap((block) => (block.type === "image" ? [block.image.assetId] : [])),
    ]),
  ];
  const [references, mediaRows] = await Promise.all([
    db
      .select({
        productId: blogRevisionProducts.productId,
        variantId: blogRevisionProducts.variantId,
        placement: blogRevisionProducts.placement,
        name: products.name,
        status: products.status,
      })
      .from(blogRevisionProducts)
      .innerJoin(products, eq(products.id, blogRevisionProducts.productId))
      .where(eq(blogRevisionProducts.revisionId, revision.id))
      .orderBy(asc(blogRevisionProducts.position)),
    mediaIds.length
      ? db
          .select({ id: mediaAssets.id, key: mediaAssets.objectKey })
          .from(mediaAssets)
          .where(
            and(
              inArray(mediaAssets.id, mediaIds),
              reusableLibraryAsset,
              eq(mediaAssets.mediaType, "IMAGE")
            )
          )
      : [],
  ]);
  const productRows = new Map(
    references.map(({ productId: id, name, status }) => [id, { id, name, status }])
  );
  return {
    articleId: item.id,
    slug: item.slug,
    version: item.version,
    status: item.status,
    published: item.publishedRevisionId !== null,
    hasDraft: item.draftRevisionId !== null,
    revisionId: revision.id,
    document: {
      title: revision.title,
      summary: revision.summary,
      category: revision.category,
      authorName: revision.authorName,
      authorUrl: revision.authorUrl,
      cover,
      seoTitle: revision.seoTitle,
      seoDescription: revision.seoDescription,
      featuredPosition: revision.featuredPosition,
      blocks: revision.blocks,
      relatedProducts: references
        .filter(({ placement }) => placement === "RELATED")
        .map(({ productId, variantId }) => ({ productId, variantId })),
    },
    products: await productOptions([...productRows.values()]),
    media: mediaRows.map(({ id, key }) => ({
      id,
      name: key.split("/").at(-1) ?? key,
      url: resolvePublicMediaUrl(key),
    })),
  };
}
