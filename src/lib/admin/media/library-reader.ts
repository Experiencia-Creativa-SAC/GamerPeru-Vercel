import "server-only";
import { and, asc, desc, eq, inArray, notInArray, sql } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import { mediaAssets, mediaStorageBudget, type HomeSectionType } from "@/db/schema";
import { sectionHeadline } from "@/lib/home/section-headline";
import {
  assignedMedia,
  assignedMediaId,
  libraryPublicAsset,
  mediaReferences,
  reusableLibraryAsset,
} from "./references";
import { resolvePublicMediaUrl } from "@/lib/media/resolve-public-media-url";
import { ALLOWED_IMAGE_MIME_TYPES } from "@/lib/admin/catalog/publish-readiness";
import {
  MEDIA_FORMATS,
  MEDIA_PAGE_SIZE,
  type mediaListSchema,
  type MediaLibraryPage,
  type MediaLibraryMode,
  type MediaLibrarySummary,
  type MediaUsage,
} from "./library-contract";

const publicImage = and(libraryPublicAsset, eq(mediaAssets.mediaType, "IMAGE"));
const storedName = sql<string>`regexp_replace(${mediaAssets.objectKey}, '^.*/', '')`;
// New signed uploads retain a sanitized basename followed by a unique suffix. Older keys stay intact.
const filename = sql<string>`regexp_replace(${storedName}, '--[0-9a-f-]{36}(\\.[a-zA-Z0-9]+)$', '\\1')`;

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

export async function readMediaLibrary(
  filters: z.output<typeof mediaListSchema>,
  mode: MediaLibraryMode | undefined,
  database = db
): Promise<MediaLibraryPage> {
  const order = {
    newest: desc(mediaAssets.createdAt),
    oldest: asc(mediaAssets.createdAt),
    name: asc(sql`lower(${filename})`),
    largest: desc(mediaAssets.fileSizeBytes),
    smallest: asc(mediaAssets.fileSizeBytes),
  }[filters.sort];
  const query = filters.search;
  const escapedQuery = "%" + escapeLike(query) + "%";
  const normalizedQuery =
    "%" + escapeLike(query.normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, "-")) + "%";
  // Date inputs and display use the same business time zone, irrespective of the browser or database zone.
  const rows = await database
    .select({
      id: mediaAssets.id,
      name: filename,
      objectKey: mediaAssets.objectKey,
      mimeType: mediaAssets.mimeType,
      size: mediaAssets.fileSizeBytes,
      width: mediaAssets.width,
      height: mediaAssets.height,
      createdAt: mediaAssets.createdAt,
      assigned: sql<boolean>`${assignedMediaId} IS NOT NULL`,
      deletionPending: sql<boolean>`${mediaAssets.deletionRequestedAt} IS NOT NULL`,
    })
    .from(mediaAssets)
    .leftJoin(assignedMedia, eq(assignedMediaId, mediaAssets.id))
    .where(
      and(
        mode ? and(reusableLibraryAsset, eq(mediaAssets.mediaType, "IMAGE")) : publicImage,
        mode ? inArray(mediaAssets.mimeType, ALLOWED_IMAGE_MIME_TYPES) : undefined,
        query
          ? sql`(${storedName} ILIKE ${escapedQuery} OR ${filename} ILIKE ${escapedQuery} OR ${filename} ILIKE ${normalizedQuery})`
          : undefined,
        filters.format === "other"
          ? notInArray(
              mediaAssets.mimeType,
              MEDIA_FORMATS.map(([mime]) => mime)
            )
          : filters.format
            ? eq(mediaAssets.mimeType, filters.format)
            : undefined,
        filters.from
          ? sql`${mediaAssets.createdAt} >= (${filters.from}::date::timestamp AT TIME ZONE 'America/Lima')`
          : undefined,
        filters.to
          ? sql`${mediaAssets.createdAt} < ((${filters.to}::date + 1)::timestamp AT TIME ZONE 'America/Lima')`
          : undefined,
        filters.assignment === "assigned"
          ? sql`${assignedMediaId} IS NOT NULL`
          : filters.assignment === "unassigned"
            ? sql`${assignedMediaId} IS NULL AND ${mediaAssets.deletionRequestedAt} IS NULL`
            : filters.assignment === "pending"
              ? sql`${mediaAssets.deletionRequestedAt} IS NOT NULL`
              : undefined
      )
    )
    .orderBy(order, asc(mediaAssets.id))
    .limit(MEDIA_PAGE_SIZE + 1)
    .offset((filters.page - 1) * MEDIA_PAGE_SIZE);
  return {
    hasNext: rows.length > MEDIA_PAGE_SIZE,
    images: rows.slice(0, MEDIA_PAGE_SIZE).map(({ objectKey, createdAt, ...row }) => ({
      ...row,
      url: row.deletionPending ? null : resolvePublicMediaUrl(objectKey),
      createdAt: createdAt.toISOString(),
    })),
  };
}

export async function readMediaLibrarySummary(database = db): Promise<MediaLibrarySummary> {
  const [summary] = await database
    .select({
      total: sql<number>`count(*)::int`,
      assigned: sql<number>`(count(*) FILTER (WHERE ${assignedMediaId} IS NOT NULL))::int`,
      pending: sql<number>`(count(*) FILTER (WHERE ${mediaAssets.deletionRequestedAt} IS NOT NULL))::int`,
    })
    .from(mediaAssets)
    .leftJoin(assignedMedia, eq(assignedMediaId, mediaAssets.id))
    .where(publicImage);
  const [budget] = await database
    .select({
      usedBytes: mediaStorageBudget.usedBytes,
      budgetBytes: mediaStorageBudget.budgetBytes,
    })
    .from(mediaStorageBudget)
    .where(eq(mediaStorageBudget.id, 1));
  if (!summary || !budget) throw new Error("No se pudo leer el presupuesto de medios.");
  return { ...summary, ...budget };
}

type MediaUsageRow = {
  owner_id: string;
  placement: MediaUsage["placement"];
  variant_id: string | null;
  variant_title: string | null;
  owner_name: string | null;
  section_type: HomeSectionType | null;
  section_content: Record<string, unknown> | null;
  section_visible: boolean | null;
};

export async function readMediaUsage(
  assetId: string,
  page: number,
  database: Pick<typeof db, "execute"> = db
): Promise<{ items: MediaUsage[]; hasNext: boolean }> {
  const rows = await database.execute<MediaUsageRow>(sql`
    WITH usages AS (
      SELECT DISTINCT refs.placement, refs.owner_id, refs.variant_id
        FROM (${mediaReferences}) AS refs
        JOIN ${mediaAssets} ON ${mediaAssets.id} = refs.asset_id
        WHERE ${mediaAssets.id} = ${assetId} AND ${publicImage}
    )
    SELECT u.*, COALESCE(p.name, b.name, article_title.title, article.slug) AS owner_name, v.title AS variant_title,
           h.section_type, h.content AS section_content, h.is_visible AS section_visible
      FROM usages u
      LEFT JOIN products p ON p.id = u.owner_id AND u.placement NOT IN ('HOME', 'BRAND', 'BLOG')
      LEFT JOIN brands b ON b.id = u.owner_id AND u.placement = 'BRAND'
      LEFT JOIN home_sections h ON h.id = u.owner_id AND u.placement = 'HOME'
      LEFT JOIN product_variants v ON v.id = u.variant_id AND v.product_id = p.id
      LEFT JOIN blog_articles article ON article.id = u.owner_id AND u.placement = 'BLOG'
      LEFT JOIN blog_article_revisions article_title
        ON article_title.id = COALESCE(article.published_revision_id, article.draft_revision_id)
      ORDER BY owner_name, h.display_order, u.owner_id, u.placement, u.variant_id
      LIMIT ${MEDIA_PAGE_SIZE + 1} OFFSET ${(page - 1) * MEDIA_PAGE_SIZE}
  `);
  const items = rows.slice(0, MEDIA_PAGE_SIZE).map((row): MediaUsage => {
    const name = row.section_type
      ? sectionHeadline({ type: row.section_type, content: row.section_content ?? {} })
      : (row.owner_name ?? "Referencia histórica");
    return {
      ownerId: row.owner_id,
      name,
      variantId: row.variant_id,
      variantTitle: row.variant_title,
      placement: row.placement,
      sectionVisible: row.section_visible,
    };
  });
  return { items, hasNext: rows.length > MEDIA_PAGE_SIZE };
}
