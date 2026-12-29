import { variantTitleSlug } from "@/lib/catalog/card-colors";
import type { ProductVariantDetail } from "@/lib/catalog/product-detail-types";

/** Query parameter that names the selected variant: /productos/atk-a9?color=blanco */
export const VARIANT_URL_PARAM = "color";

/** Exact selection for historical variants whose normalized titles collide. */
export function variantIdSelection(id: string): string {
  return `id-${id}`;
}

/** "Negro / Dorado" -> "negro-dorado": accents stripped, anything else collapsed to dashes. */
export function variantUrlSlug(variant: Pick<ProductVariantDetail, "title">): string {
  return variantTitleSlug(variant.title);
}

/** The variant a shared link points at, or null when the parameter is missing or unknown. */
export function findVariantFromSearch(
  variants: ProductVariantDetail[],
  search: string
): ProductVariantDetail | null {
  return findProductVariant(variants, new URLSearchParams(search).get(VARIANT_URL_PARAM));
}

export function findProductVariant(
  variants: ProductVariantDetail[],
  wanted: string | null | undefined
): ProductVariantDetail | null {
  if (!wanted) return null;
  const slug = wanted.trim().toLowerCase();
  return (
    variants.find((variant) => variantUrlSlug(variant) === slug) ??
    variants.find((variant) => variantIdSelection(variant.id) === slug) ??
    null
  );
}

/** Same path with the variant's parameter set, keeping any other query and the hash. */
export function buildVariantHref(
  currentHref: string,
  variant: Pick<ProductVariantDetail, "title">
): string {
  return buildVariantSelectionHref(currentHref, variantUrlSlug(variant));
}

export function buildVariantSelectionHref(currentHref: string, selection: string): string {
  const url = new URL(currentHref, "https://gamerperu.com");
  url.searchParams.set(VARIANT_URL_PARAM, selection);
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Deterministic default variant resolution:
 * 1. displayOrder ASC
 * 2. priceCents ASC
 * 3. id ASC (lexicographical)
 */
export function resolveCanonicalDefaultVariant(
  variants: ProductVariantDetail[]
): ProductVariantDetail {
  if (variants.length === 0) {
    throw new Error("Cannot resolve default variant from empty variant array");
  }

  const sorted = [...variants].sort((a, b) => {
    if (a.displayOrder !== b.displayOrder) {
      return a.displayOrder - b.displayOrder;
    }
    if (a.priceCents !== b.priceCents) {
      return a.priceCents - b.priceCents;
    }
    return a.id.localeCompare(b.id);
  });

  const first = sorted[0];
  if (!first) {
    throw new Error("Cannot resolve default variant");
  }
  return first;
}

/** Keep the existing default unless this product's editorial landing prioritizes sellable options. */
export function resolveProductDefaultVariant(
  slug: string,
  variants: ProductVariantDetail[]
): ProductVariantDetail {
  if (slug === "atk-sky-xsoft") {
    const available = variants.filter((variant) => variant.status === "ACTIVE" && variant.inStock);
    if (available.length) return resolveCanonicalDefaultVariant(available);
  }
  return resolveCanonicalDefaultVariant(variants);
}
