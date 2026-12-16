import "server-only";
import { and, asc, desc, eq, inArray, notInArray, sql } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import { mediaAssets, productMedia, products, productVariants } from "@/db/schema";
import { resolvePublicMediaUrl } from "@/lib/media/resolve-public-media-url";
import { ALLOWED_IMAGE_MIME_TYPES } from "@/lib/admin/catalog/publish-readiness";
import {
  MEDIA_FORMATS,
  MEDIA_PAGE_SIZE,
  type mediaListSchema,
  type MediaLibraryPage,
  type MediaLibraryMode,
  type MediaUsage,
} from "./library-contract";

const publicImage = and(
  eq(mediaAssets.securityClass, "PUBLIC_MEDIA"),
  eq(mediaAssets.mediaType, "IMAGE")
);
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
  const assignments = database.$with("assigned_media").as(
    database
      .select({ id: productMedia.mediaAssetId })
      .from(productMedia)
      .union(
        database
          .select({ id: sql<string>`${products.primaryMediaId}` })
          .from(products)
          .where(sql`${products.primaryMediaId} IS NOT NULL`)
      )
  );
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
    .with(assignments)
    .select({
      id: mediaAssets.id,
      name: filename,
      objectKey: mediaAssets.objectKey,
      mimeType: mediaAssets.mimeType,
      size: mediaAssets.fileSizeBytes,
      width: mediaAssets.width,
      height: mediaAssets.height,
      createdAt: mediaAssets.createdAt,
      assigned: sql<boolean>`${assignments.id} IS NOT NULL`,
    })
    .from(mediaAssets)
    .leftJoin(assignments, eq(assignments.id, mediaAssets.id))
    .where(
      and(
        publicImage,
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
          ? sql`${assignments.id} IS NOT NULL`
          : filters.assignment === "unassigned"
            ? sql`${assignments.id} IS NULL`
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
      url: resolvePublicMediaUrl(objectKey),
      createdAt: createdAt.toISOString(),
    })),
  };
}

export async function readMediaUsage(
  assetId: string,
  page: number,
  database = db
): Promise<{ items: MediaUsage[]; hasNext: boolean }> {
  const references = database.$with("media_references").as(
    database
      .select({
        productId: sql<string>`${productMedia.productId}`.as("product_id"),
        name: products.name,
        variantId: sql<string | null>`${productMedia.variantId}`.as("variant_id"),
        variantTitle: sql<string | null>`${productVariants.title}`.as("variant_title"),
        placement: sql<MediaUsage["placement"]>`${productMedia.placement}::text`.as("placement"),
      })
      .from(productMedia)
      .innerJoin(products, eq(products.id, productMedia.productId))
      .leftJoin(
        productVariants,
        and(
          eq(productVariants.id, productMedia.variantId),
          eq(productVariants.productId, products.id)
        )
      )
      .innerJoin(mediaAssets, eq(mediaAssets.id, productMedia.mediaAssetId))
      .where(and(eq(mediaAssets.id, assetId), publicImage))
      .union(
        database
          .select({
            productId: sql<string>`${products.id}`,
            name: products.name,
            variantId: sql<string | null>`NULL::uuid`,
            variantTitle: sql<string | null>`NULL::text`,
            placement: sql<MediaUsage["placement"]>`'PRIMARY'::text`,
          })
          .from(products)
          .innerJoin(mediaAssets, eq(mediaAssets.id, products.primaryMediaId))
          .where(and(eq(mediaAssets.id, assetId), publicImage))
      )
  );
  const rows = await database
    .with(references)
    .select()
    .from(references)
    .orderBy(
      asc(references.name),
      asc(references.productId),
      asc(references.placement),
      asc(references.variantId)
    )
    .limit(MEDIA_PAGE_SIZE + 1)
    .offset((page - 1) * MEDIA_PAGE_SIZE);
  return { items: rows.slice(0, MEDIA_PAGE_SIZE), hasNext: rows.length > MEDIA_PAGE_SIZE };
}
