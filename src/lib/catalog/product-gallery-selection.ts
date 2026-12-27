import type { ProductMediaItem } from "./product-detail-types";

type GalleryItem = Pick<ProductMediaItem, "variantId" | "mediaAssetId" | "displayOrder"> & {
  asset: Pick<ProductMediaItem["asset"], "mimeType">;
};

export type GalleryMediaType = "image" | "video" | "unsupported";

/**
 * Classifies public media assets based on trusted MIME metadata.
 */
export function getGalleryMediaType(mimeType: string | null | undefined): GalleryMediaType {
  if (!mimeType || typeof mimeType !== "string") {
    return "unsupported";
  }
  const lower = mimeType.toLowerCase().trim();
  if (lower.startsWith("image/")) {
    return "image";
  }
  if (lower.startsWith("video/")) {
    return "video";
  }
  return "unsupported";
}

export function isSupportedGalleryMime(mimeType: string | null | undefined): boolean {
  const type = getGalleryMediaType(mimeType);
  return type === "image" || type === "video";
}

/**
 * Builds the canonical eligible and deduplicated gallery set for the selected variant.
 *
 * Rules:
 * 1. Variant eligibility: media rows where `variantId === null` or `variantId === selectedVariantId`.
 * 2. safePrimaryMedia: included if `primaryMedia !== null`, variant eligible, and supported MIME.
 * 3. MIME filtering: Omit unsupported DOCUMENT/arbitrary MIME assets from the PDP gallery.
 * 4. Deduplicate deterministically by `mediaAssetId`.
 * 5. Sort deterministically by `displayOrder ASC`.
 */
export function buildEligibleGallery<Item extends GalleryItem>(
  media: readonly Item[],
  primaryMedia: Item | null,
  selectedVariantId: string
): Item[] {
  const seenAssetIds = new Set<string>();
  const items: Item[] = [];

  // 1. Safe primaryMedia check
  const isPrimarySafe =
    primaryMedia !== null &&
    (primaryMedia.variantId === null || primaryMedia.variantId === selectedVariantId) &&
    isSupportedGalleryMime(primaryMedia.asset?.mimeType);

  if (isPrimarySafe && primaryMedia) {
    seenAssetIds.add(primaryMedia.mediaAssetId);
    items.push(primaryMedia);
  }

  // 2. Filter eligible media rows
  for (const item of media) {
    const isVariantEligible = item.variantId === null || item.variantId === selectedVariantId;
    const isMimeSupported = isSupportedGalleryMime(item.asset?.mimeType);

    if (isVariantEligible && isMimeSupported && !seenAssetIds.has(item.mediaAssetId)) {
      seenAssetIds.add(item.mediaAssetId);
      items.push(item);
    }
  }

  // 3. Sort deterministically by displayOrder
  return items.sort((a, b) => a.displayOrder - b.displayOrder);
}

/**
 * Resolves the canonical default focused media index given the eligible gallery.
 *
 * Precedence:
 * 1. First selected-variant-specific media (`variantId === selectedVariantId`)
 * 2. safePrimaryMedia (if eligible and supported)
 * 3. First global media (`variantId === null`)
 * 4. Fallback index (-1 or 0)
 */
export function resolveDefaultFocusedIndex(
  gallery: readonly GalleryItem[],
  primaryMedia: GalleryItem | null,
  selectedVariantId: string,
  preferredMediaAssetId?: string | null
): number {
  if (gallery.length === 0) {
    return -1;
  }

  const preferredIndex = gallery.findIndex(
    (item) =>
      item.mediaAssetId === preferredMediaAssetId && item.asset.mimeType.startsWith("image/")
  );
  if (preferredIndex >= 0) return preferredIndex;

  // 1. First selected-variant-specific media
  const variantIndex = gallery.findIndex((m) => m.variantId === selectedVariantId);
  if (variantIndex !== -1) {
    return variantIndex;
  }

  // 2. safePrimaryMedia
  const isPrimarySafe =
    primaryMedia !== null &&
    (primaryMedia.variantId === null || primaryMedia.variantId === selectedVariantId) &&
    isSupportedGalleryMime(primaryMedia.asset?.mimeType);

  if (isPrimarySafe && primaryMedia) {
    const primaryIndex = gallery.findIndex((m) => m.mediaAssetId === primaryMedia.mediaAssetId);
    if (primaryIndex !== -1) {
      return primaryIndex;
    }
  }

  // 3. First global media
  const globalIndex = gallery.findIndex((m) => m.variantId === null);
  if (globalIndex !== -1) {
    return globalIndex;
  }

  // 4. Default to first item
  return 0;
}
