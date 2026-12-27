import "server-only";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  brands,
  categories,
  mediaAssets,
  productMedia,
  products,
  productVariantMerchantDetails,
  productVariants,
} from "@/db/schema";
import { sellableVariantUnits } from "@/lib/catalog/postgres-product-detail-queries";
import type { MerchantProduct, MerchantMedia, MerchantVariant } from "./google-rss";

export async function readGoogleMerchantCatalog(): Promise<MerchantProduct[]> {
  const activeVariants = db
    .select({
      items: sql<MerchantVariant[]>`jsonb_agg(jsonb_build_object(
        'id', ${productVariants.id},
        'sku', ${productVariants.sku},
        'title', ${productVariants.title},
        'priceCents', ${productVariants.priceCents},
        'attributes', ${productVariants.attributes},
        'availableUnits', ${sellableVariantUnits},
        'condition', ${productVariantMerchantDetails.condition},
        'verifiedGtin', ${productVariantMerchantDetails.verifiedGtin},
        'verifiedMpn', ${productVariantMerchantDetails.verifiedMpn}
      ) order by ${productVariants.displayOrder}, ${productVariants.createdAt}, ${productVariants.id})`.as(
        "variant_items"
      ),
    })
    .from(productVariants)
    .leftJoin(
      productVariantMerchantDetails,
      eq(productVariantMerchantDetails.variantId, productVariants.id)
    )
    .where(and(eq(productVariants.productId, products.id), eq(productVariants.status, "ACTIVE")))
    .as("active_variants");

  const gallery = db
    .select({
      items: sql<MerchantMedia[] | null>`jsonb_agg(jsonb_build_object(
        'mediaAssetId', ${productMedia.mediaAssetId},
        'variantId', ${productMedia.variantId},
        'displayOrder', ${productMedia.displayOrder},
        'asset', jsonb_build_object(
          'objectKey', ${mediaAssets.objectKey}, 'mimeType', ${mediaAssets.mimeType},
          'width', ${mediaAssets.width}, 'height', ${mediaAssets.height}
        )
      ) order by ${productMedia.displayOrder}, ${productMedia.createdAt}, ${productMedia.id})`.as(
        "gallery_items"
      ),
    })
    .from(productMedia)
    .innerJoin(
      mediaAssets,
      and(
        eq(mediaAssets.id, productMedia.mediaAssetId),
        eq(mediaAssets.securityClass, "PUBLIC_MEDIA"),
        isNull(mediaAssets.deletionRequestedAt)
      )
    )
    .where(and(eq(productMedia.productId, products.id), eq(productMedia.placement, "GALLERY")))
    .as("gallery");

  // One statement and snapshot, with one row per product instead of multiplying variants by images.
  const rows = await db
    .select({
      id: products.id,
      slug: products.slug,
      name: products.name,
      description: products.description,
      subtitle: products.subtitle,
      brand: brands.name,
      category: categories.name,
      presentation: sql<unknown>`${products.pdpConfig}->'variants'`,
      primaryId: products.primaryMediaId,
      primaryAsset: {
        objectKey: mediaAssets.objectKey,
        mimeType: mediaAssets.mimeType,
        width: mediaAssets.width,
        height: mediaAssets.height,
      },
      variants: activeVariants.items,
      media: gallery.items,
    })
    .from(products)
    .innerJoin(brands, and(eq(products.brandId, brands.id), eq(brands.status, "PUBLISHED")))
    .innerJoin(
      categories,
      and(eq(products.categoryId, categories.id), eq(categories.status, "PUBLISHED"))
    )
    .innerJoinLateral(activeVariants, sql`${activeVariants.items} is not null`)
    .leftJoinLateral(gallery, sql`true`)
    .leftJoin(
      mediaAssets,
      and(
        eq(mediaAssets.id, products.primaryMediaId),
        eq(mediaAssets.securityClass, "PUBLIC_MEDIA"),
        isNull(mediaAssets.deletionRequestedAt)
      )
    )
    .where(eq(products.status, "PUBLISHED"))
    .orderBy(asc(products.id));

  return rows.map(({ primaryId, primaryAsset, media, ...product }) => ({
    ...product,
    media: media ?? [],
    primaryMedia: primaryId
      ? primaryAsset && {
          mediaAssetId: primaryId,
          variantId: null,
          displayOrder: 0,
          asset: primaryAsset,
        }
      : (media?.[0] ?? null),
  }));
}
