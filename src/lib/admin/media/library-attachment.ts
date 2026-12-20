import "server-only";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  auditEvents,
  mediaAssets,
  productMedia,
  products,
  productVariants,
  type NewProductMedia,
  type ProductMedia,
} from "@/db/schema";
import { requirePermission } from "@/lib/auth/rbac";
import { CatalogDomainError } from "@/lib/admin/catalog/types";
import { ALLOWED_IMAGE_MIME_TYPES } from "@/lib/admin/catalog/publish-readiness";
import type { AdminStorySelectableMedia } from "@/lib/admin/catalog/story-reader";
import { resolvePublicMediaUrl } from "@/lib/media/resolve-public-media-url";
import type { MediaAttachmentInput } from "./library-contract";
import { reusableLibraryAsset } from "./references";

export async function attachLibraryImages(input: MediaAttachmentInput, database = db) {
  const author = await requirePermission("catalog:manage");
  const ids = [...new Set(input.assetIds.map((id) => id.toLowerCase()))];
  return database.transaction(async (tx) => {
    // The gallery uploader, reorder, variant reassignment, detach and story writers use this lock.
    const [product] = await tx
      .select({ status: products.status })
      .from(products)
      .where(eq(products.id, input.productId))
      .for("update");
    if (!product)
      throw new CatalogDomainError("El producto solicitado no existe.", "PRODUCT_NOT_FOUND", 404);

    const variantId =
      input.placement === "GALLERY" ? (input.variantId?.toLowerCase() ?? null) : null;
    if (variantId) {
      const [variant] = await tx
        .select({ id: productVariants.id })
        .from(productVariants)
        .where(
          and(eq(productVariants.id, variantId), eq(productVariants.productId, input.productId))
        )
        .for("key share");
      if (!variant)
        throw new CatalogDomainError(
          "La variante no pertenece al producto.",
          "MEDIA_VARIANT_PRODUCT_MISMATCH",
          400
        );
    }
    const assets = await tx
      .select()
      .from(mediaAssets)
      .where(
        and(
          inArray(mediaAssets.id, ids),
          reusableLibraryAsset,
          eq(mediaAssets.mediaType, "IMAGE"),
          inArray(mediaAssets.mimeType, ALLOWED_IMAGE_MIME_TYPES)
        )
      )
      .orderBy(asc(mediaAssets.id))
      .for("share");
    const available = new Map(
      assets.flatMap((asset) => {
        const publicUrl = resolvePublicMediaUrl(asset.objectKey);
        return publicUrl ? [[asset.id, { ...asset, publicUrl }] as const] : [];
      })
    );
    if (available.size !== ids.length)
      throw new CatalogDomainError(
        "Alguna imagen ya no está disponible.",
        "MEDIA_LIBRARY_UNAVAILABLE",
        422
      );

    const links = await tx
      .select()
      .from(productMedia)
      .where(
        and(eq(productMedia.productId, input.productId), inArray(productMedia.mediaAssetId, ids))
      )
      .orderBy(
        desc(sql`${productMedia.placement} = 'GALLERY'`),
        asc(productMedia.displayOrder),
        asc(productMedia.id)
      );
    const byAsset = new Map<string, ProductMedia>();
    for (const link of links)
      if (!byAsset.has(link.mediaAssetId)) byAsset.set(link.mediaAssetId, link);
    const newAssets = ids.filter((id) => {
      const link = byAsset.get(id);
      return !link || (link.placement === "STORY" && input.placement === "GALLERY");
    });
    const changes: ProductMedia[] = [];
    if (newAssets.length > 0) {
      const [order] = await tx
        .select({ max: sql<number>`coalesce(max(${productMedia.displayOrder}), -1)` })
        .from(productMedia)
        .where(
          and(
            eq(productMedia.productId, input.productId),
            eq(productMedia.placement, input.placement)
          )
        );
      const firstOrder = Number(order?.max ?? -1) + 1;
      const inserts: NewProductMedia[] = [];
      const promotions: { id: string; order: number }[] = [];
      for (const [index, assetId] of newAssets.entries()) {
        const existing = byAsset.get(assetId);
        const displayOrder = firstOrder + index;
        if (existing) promotions.push({ id: existing.id, order: displayOrder });
        else
          inserts.push({
            productId: input.productId,
            mediaAssetId: assetId,
            placement: input.placement,
            variantId,
            displayOrder,
          });
      }
      if (inserts.length > 0)
        changes.push(...(await tx.insert(productMedia).values(inserts).returning()));
      if (promotions.length > 0) {
        const cases = sql.join(
          promotions.map(({ id, order }) => sql`when ${id}::uuid then ${order}::integer`),
          sql` `
        );
        const promoted = await tx
          .update(productMedia)
          .set({
            displayOrder: sql`case ${productMedia.id} ${cases} else ${productMedia.displayOrder} end`,
            placement: "GALLERY",
            variantId,
          })
          .where(
            inArray(
              productMedia.id,
              promotions.map(({ id }) => id)
            )
          )
          .returning();
        changes.push(...promoted);
      }
      for (const link of changes) byAsset.set(link.mediaAssetId, link);
    }
    const placed = ids.map((id) => byAsset.get(id)!);
    if (changes.length > 0) {
      await tx.insert(auditEvents).values(
        changes.map((link) => ({
          actorType: "ADMIN" as const,
          actorId: author.authUserId,
          action: "catalog:media:attach",
          targetType: "product_media",
          targetId: link.id,
          metadata: {
            product_id: input.productId,
            media_asset_id: link.mediaAssetId,
            placement: link.placement,
            variant_id: link.variantId,
            object_key: available.get(link.mediaAssetId)!.objectKey,
            source: "library",
          },
        }))
      );
    }
    const variantIds = [
      ...new Set(placed.flatMap((link) => (link.variantId ? [link.variantId] : []))),
    ];
    const variants =
      input.placement === "STORY" && variantIds.length
        ? await tx
            .select({ id: productVariants.id, title: productVariants.title })
            .from(productVariants)
            .where(
              and(
                eq(productVariants.productId, input.productId),
                inArray(productVariants.id, variantIds)
              )
            )
        : [];
    const media = placed.map((link): AdminStorySelectableMedia => {
      const asset = available.get(link.mediaAssetId)!;
      return {
        productMediaId: link.id,
        mediaAssetId: asset.id,
        variantId: link.variantId,
        variantTitle: variants.find((variant) => variant.id === link.variantId)?.title ?? null,
        displayOrder: link.displayOrder,
        placement: link.placement,
        mediaType: "IMAGE",
        mimeType: asset.mimeType,
        publicUrl: asset.publicUrl,
        width: asset.width,
        height: asset.height,
        altText: asset.altText,
      };
    });
    return { media, linked: changes.length, productStatus: product.status };
  });
}
