import type { ValidatedSpecificationField } from "@/lib/discovery-filters/types";
import { variantUrlSlug, VARIANT_URL_PARAM } from "@/components/product-detail/variant-url";
import type { ProductComparisonPayload } from "./product-comparison-schema";

export interface ComparisonProduct {
  id: string;
  name: string;
  slug: string;
  categoryId: string;
  imageUrl: string | null;
  fields: Array<Pick<ValidatedSpecificationField, "key" | "label" | "dataType" | "unit">>;
  variants: Array<{
    id: string;
    title: string;
    priceCents: number;
    inStock: boolean;
    imageUrl: string | null;
    values: Record<string, string>;
  }>;
}

export function projectProductComparison(
  currentId: string,
  payload: ProductComparisonPayload,
  products: ReadonlyMap<string, ComparisonProduct>
) {
  const current = products.get(currentId);
  if (!payload.enabled || !current) return null;
  const selection = [
    { ...payload.current, productId: currentId },
    ...payload.alternatives.filter(({ productId }) => productId !== currentId),
  ];
  const models = selection.flatMap(({ productId, variantId, note }) => {
    const product = products.get(productId);
    if (!product) return [];
    const variant = variantId
      ? product.variants.find(({ id }) => id === variantId)
      : (product.variants.find(({ inStock }) => inStock) ?? product.variants[0]);
    if (!variant) return [];
    const variantSlug = variantUrlSlug(variant);
    const uniqueVariant =
      variantSlug &&
      product.variants.filter((option) => variantUrlSlug(option) === variantSlug).length === 1;
    const href =
      "/productos/" +
      encodeURIComponent(product.slug) +
      (variantId && uniqueVariant
        ? "?" + new URLSearchParams({ [VARIANT_URL_PARAM]: variantSlug })
        : "");
    return [
      {
        product,
        variant,
        href,
        note,
        current: productId === currentId,
      },
    ];
  });
  if (!models[0]?.current || models.length < 2) return null;
  const rows = payload.fields.flatMap((key) => {
    const field = current.fields.find((item) => item.key === key);
    if (!field) return [];
    const values = models.map(({ product, variant }) => {
      const source = product.fields.find((item) => item.key === key);
      const compatible =
        source?.dataType === field.dataType &&
        (source.unit ?? "") === (field.unit ?? "") &&
        (product.categoryId === current.categoryId ||
          source.label.toLowerCase() === field.label.toLowerCase());
      return compatible && Object.hasOwn(variant.values, key)
        ? (variant.values[key] ?? null)
        : null;
    });
    return [{ key, label: field.label, values }];
  });
  return rows.length ? { models, rows } : null;
}
