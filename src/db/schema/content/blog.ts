import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  timestamp,
  unique,
  uuid,
  varchar,
  type PgTableExtraConfigValue,
} from "drizzle-orm/pg-core";
import { BLOG_CATEGORIES } from "../../../lib/blog/categories";
import type { BlogBlock } from "../../../lib/blog/contract";
import { generateUuidV7 } from "../../utils/uuid";
import { mediaAssets } from "../catalog/media-assets";
import { productVariants } from "../catalog/product-variants";
import { products } from "../catalog/products";
import { catalogStatusEnum } from "../enums";

export const blogCategoryEnum = pgEnum("blog_category", BLOG_CATEGORIES);

export const blogArticles = pgTable(
  "blog_articles",
  {
    id: uuid("id").primaryKey(),
    slug: varchar("slug", { length: 120 }).notNull(),
    status: catalogStatusEnum("status").notNull().default("DRAFT"),
    version: integer("version").notNull().default(0),
    draftRevisionId: uuid("draft_revision_id"),
    publishedRevisionId: uuid("published_revision_id"),
    firstPublishedAt: timestamp("first_published_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table): PgTableExtraConfigValue[] => [
    unique("blog_articles_slug_unique").on(table.slug),
    foreignKey({
      name: "blog_articles_draft_revision_fk",
      columns: [table.id, table.draftRevisionId],
      foreignColumns: [blogArticleRevisions.articleId, blogArticleRevisions.id],
    }),
    foreignKey({
      name: "blog_articles_published_revision_fk",
      columns: [table.id, table.publishedRevisionId],
      foreignColumns: [blogArticleRevisions.articleId, blogArticleRevisions.id],
    }),
    check(
      "blog_articles_slug_check",
      sql`${table.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND ${table.slug} NOT IN ('buscar', 'categoria')`
    ),
    check("blog_articles_version_check", sql`${table.version} >= 0`),
    check(
      "blog_articles_lifecycle_check",
      sql`
        (${table.publishedRevisionId} IS NULL) = (${table.firstPublishedAt} IS NULL)
        AND (${table.status} <> 'PUBLISHED' OR ${table.publishedRevisionId} IS NOT NULL)
        AND (${table.status} <> 'DRAFT' OR ${table.publishedRevisionId} IS NULL)
        AND (${table.status} = 'ARCHIVED') = (${table.archivedAt} IS NOT NULL)
        AND (${table.draftRevisionId} IS NULL OR ${table.draftRevisionId} IS DISTINCT FROM ${table.publishedRevisionId})
      `
    ),
    index("blog_articles_published_idx")
      .on(table.firstPublishedAt, table.id)
      .where(sql`${table.status} = 'PUBLISHED'`),
  ]
).enableRLS();

export const blogArticleRevisions = pgTable(
  "blog_article_revisions",
  {
    id: uuid("id")
      .primaryKey()
      .$defaultFn(() => generateUuidV7()),
    articleId: uuid("article_id").notNull(),
    revisionNumber: integer("revision_number").notNull(),
    title: varchar("title", { length: 160 }).notNull(),
    summary: varchar("summary", { length: 320 }).notNull(),
    category: blogCategoryEnum("category").notNull(),
    authorName: varchar("author_name", { length: 120 }).notNull(),
    authorUrl: varchar("author_url", { length: 2048 }),
    coverMediaId: uuid("cover_media_id").references(() => mediaAssets.id, { onDelete: "restrict" }),
    coverAlt: varchar("cover_alt", { length: 255 }),
    coverCaption: varchar("cover_caption", { length: 240 }),
    seoTitle: varchar("seo_title", { length: 160 }),
    seoDescription: varchar("seo_description", { length: 320 }),
    featuredPosition: integer("featured_position"),
    blocks: jsonb("blocks").$type<BlogBlock[]>().notNull(),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
  },
  (table): PgTableExtraConfigValue[] => [
    foreignKey({
      name: "blog_revisions_article_fk",
      columns: [table.articleId],
      foreignColumns: [blogArticles.id],
    }),
    unique("blog_revisions_article_number_unique").on(table.articleId, table.revisionNumber),
    unique("blog_revisions_article_id_unique").on(table.articleId, table.id),
    index("blog_revisions_cover_idx").on(table.coverMediaId),
    check("blog_revisions_number_check", sql`${table.revisionNumber} > 0`),
    check("blog_revisions_blocks_check", sql`jsonb_typeof(${table.blocks}) = 'array'`),
    check(
      "blog_revisions_cover_check",
      sql`
      (${table.coverMediaId} IS NULL AND ${table.coverAlt} IS NULL AND ${table.coverCaption} IS NULL)
      OR (${table.coverMediaId} IS NOT NULL AND ${table.coverAlt} IS NOT NULL AND length(trim(${table.coverAlt})) > 0)
    `
    ),
    check(
      "blog_revisions_featured_check",
      sql`${table.featuredPosition} IS NULL OR ${table.featuredPosition} BETWEEN 1 AND 100`
    ),
  ]
).enableRLS();

export const blogRevisionMedia = pgTable(
  "blog_revision_media",
  {
    revisionId: uuid("revision_id")
      .notNull()
      .references(() => blogArticleRevisions.id, { onDelete: "restrict" }),
    mediaAssetId: uuid("media_asset_id")
      .notNull()
      .references(() => mediaAssets.id, { onDelete: "restrict" }),
  },
  (table) => [
    primaryKey({ columns: [table.revisionId, table.mediaAssetId] }),
    index("blog_revision_media_asset_idx").on(table.mediaAssetId),
  ]
).enableRLS();

export const blogRevisionProducts = pgTable(
  "blog_revision_products",
  {
    revisionId: uuid("revision_id")
      .notNull()
      .references(() => blogArticleRevisions.id, { onDelete: "restrict" }),
    position: integer("position").notNull(),
    placement: varchar("placement", { length: 12 }).$type<"RELATED" | "COMPARISON">().notNull(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    variantId: uuid("variant_id").references(() => productVariants.id, { onDelete: "restrict" }),
  },
  (table) => [
    primaryKey({ columns: [table.revisionId, table.position] }),
    index("blog_revision_products_product_idx").on(table.productId),
    index("blog_revision_products_variant_idx").on(table.variantId),
    check("blog_revision_products_position_check", sql`${table.position} >= 0`),
    check(
      "blog_revision_products_placement_check",
      sql`${table.placement} IN ('RELATED', 'COMPARISON')`
    ),
  ]
).enableRLS();
