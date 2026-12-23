import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { formatSpecFieldValue } from "@/components/product-detail/hardware-specifications";
import { validateSpecificationSchema } from "@/lib/discovery-filters/schema-validation";
import type { ValidatedSpecificationField } from "@/lib/discovery-filters/types";
import { resolvePublicMediaUrl } from "@/lib/media/resolve-public-media-url";
import { logger } from "@/lib/logger";
import { cacheCatalogQuery } from "./catalog-cache";
import { buildMousePdpSpecifications } from "./mouse-pdp-specifications";
import { MOUSE_SPEC_CATEGORY, mouseSpecificationFields } from "./mouse-specifications";
import { parseProductPdpConfig } from "./product-pdp-config";
import type { ComparisonProduct } from "./product-comparison";
import type { ProductVariantDetail } from "./product-detail-types";
import type { ValidatedStoryBlock } from "./story-validation";

interface ComparisonRow {
  id: string;
  name: string;
  slug: string;
  category_id: string;
  category_slug: string;
  image_key: string | null;
  pdp_config: unknown;
  spec_values: Record<string, unknown> | null;
  schema_id: string | null;
  schema_version: number | null;
  field_definitions: unknown;
  variants: Array<ProductVariantDetail & { imageKey: string | null }>;
}

function formatComparisonSpec(field: ValidatedSpecificationField, value: unknown): string | null {
  if (
    typeof value === "number" &&
    ((field.min !== undefined && value < field.min) ||
      (field.max !== undefined && value > field.max))
  )
    return null;
  return formatSpecFieldValue(field, value);
}

export async function readComparisonProducts(ids: readonly string[], draftOwner?: string) {
  if (!ids.length) return [];
  const rows = (await db.execute(sql`
    SELECT p.id, p.name, p.slug, c.id AS category_id, c.slug AS category_slug, p.pdp_config,
           COALESCE(primary_image.object_key, fallback_image.object_key) AS image_key,
           CASE WHEN recorded.id IS NOT NULL THEN ps.spec_values END AS spec_values,
           s.id AS schema_id, s.schema_version, s.field_definitions, options.variants
    FROM products p
    JOIN categories c ON c.id = p.category_id
    JOIN brands b ON b.id = p.brand_id
    LEFT JOIN product_specifications ps ON ps.product_id = p.id
    LEFT JOIN category_specification_schemas recorded ON recorded.id = ps.schema_id
      AND recorded.schema_version = ps.schema_version AND recorded.category_id = c.id
    LEFT JOIN category_specification_schemas s ON s.id = COALESCE(recorded.id, c.current_spec_schema_id)
      AND s.category_id = c.id
    LEFT JOIN media_assets primary_image ON primary_image.id = p.primary_media_id
      AND primary_image.security_class = 'PUBLIC_MEDIA' AND primary_image.media_type = 'IMAGE'
    LEFT JOIN LATERAL (
      SELECT ma.object_key FROM product_media pm
      JOIN media_assets ma ON ma.id = pm.media_asset_id
      WHERE pm.product_id = p.id AND pm.variant_id IS NULL AND pm.placement = 'GALLERY'
        AND ma.security_class = 'PUBLIC_MEDIA' AND ma.media_type = 'IMAGE'
      ORDER BY pm.display_order, pm.created_at, pm.id LIMIT 1
    ) fallback_image ON true
    CROSS JOIN LATERAL (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', v.id, 'productId', p.id, 'sku', v.sku, 'title', v.title, 'priceCents', v.price_cents,
        'compareAtPriceCents', v.compare_at_price_cents, 'weightGrams', v.weight_grams,
        'displayOrder', v.display_order, 'status', v.status, 'attributes', COALESCE(v.attributes, '{}'),
        'inStock', COALESCE(stock.units, 0) > 0, 'imageKey', variant_image.object_key
      ) ORDER BY v.display_order, v.created_at, v.id), '[]') AS variants
      FROM product_variants v
      LEFT JOIN LATERAL (
        SELECT SUM(ii.quantity_on_hand - ii.quantity_reserved - ii.quantity_allocated) AS units
        FROM inventory_items ii WHERE ii.variant_id = v.id
      ) stock ON true
      LEFT JOIN LATERAL (
        SELECT ma.object_key FROM product_media pm
        JOIN media_assets ma ON ma.id = pm.media_asset_id
        WHERE pm.product_id = p.id AND pm.variant_id = v.id AND pm.placement = 'GALLERY'
          AND ma.security_class = 'PUBLIC_MEDIA' AND ma.media_type = 'IMAGE'
        ORDER BY pm.display_order, pm.created_at, pm.id LIMIT 1
      ) variant_image ON true
      WHERE v.product_id = p.id AND v.status = 'ACTIVE'
    ) options
    WHERE p.id IN (${sql.join(
      ids.map((id) => sql`${id}::uuid`),
      sql`, `
    )})
      AND ((p.status = 'PUBLISHED' AND b.status = 'PUBLISHED' AND c.status = 'PUBLISHED')
        OR (p.id = ${draftOwner ?? null}::uuid AND p.status <> 'ARCHIVED'));
  `)) as unknown as ComparisonRow[];

  return rows.map((row): ComparisonProduct => {
    const schema =
      row.schema_id && row.schema_version !== null
        ? validateSpecificationSchema({
            id: row.schema_id,
            categoryId: row.category_id,
            schemaVersion: row.schema_version,
            fieldDefinitions: row.field_definitions,
          })
        : null;
    const fields = schema?.fieldDefinitions ?? [];
    const specs = schema && row.spec_values ? { schema, specValues: row.spec_values } : null;
    const isMouse = row.category_slug === MOUSE_SPEC_CATEGORY;
    const presentation = isMouse
      ? buildMousePdpSpecifications(specs, parseProductPdpConfig(row.pdp_config), row.variants)
      : null;
    return {
      id: row.id,
      name: row.name,
      slug: row.slug,
      categoryId: row.category_id,
      imageUrl: resolvePublicMediaUrl(row.image_key),
      fields: (isMouse ? mouseSpecificationFields(fields) : fields)
        .filter(({ key }) => !isMouse || key !== "peso_tolerancia")
        .map(({ key, label, dataType, unit }) => ({ key, label, dataType, unit })),
      variants: row.variants.map((variant) => {
        const mouse = presentation?.variants[variant.id] ?? presentation?.common;
        const values = mouse
          ? Object.fromEntries(
              [...mouse.highlights, ...mouse.secondary].map((v) => [v.key, v.formattedValue])
            )
          : Object.fromEntries(
              fields.flatMap((field) => {
                const override = Object.hasOwn(variant.attributes, field.key)
                  ? variant.attributes[field.key]
                  : undefined;
                const formatted =
                  override === null
                    ? null
                    : (formatComparisonSpec(field, override) ??
                      formatComparisonSpec(field, row.spec_values?.[field.key]));
                return formatted === null ? [] : [[field.key, formatted]];
              })
            );
        return {
          id: variant.id,
          title: variant.title,
          priceCents: variant.priceCents,
          inStock: variant.inStock === true,
          imageUrl: resolvePublicMediaUrl(variant.imageKey),
          values,
        };
      }),
    };
  });
}

const cachedComparisonProducts = cacheCatalogQuery(
  "story-product-comparison",
  readComparisonProducts
);

export async function loadStoryComparisonProducts(
  currentId: string,
  blocks: readonly ValidatedStoryBlock[],
  preview = false
): Promise<Map<string, ComparisonProduct>> {
  const alternatives = blocks.flatMap((block) =>
    block.type === "product_comparison" && block.payload.enabled && block.payload.fields.length
      ? block.payload.alternatives.map(({ productId }) => productId)
      : []
  );
  if (!alternatives.length) return new Map();
  const ids = [...new Set([currentId, ...alternatives])].sort();
  try {
    const products = preview
      ? await readComparisonProducts(ids, currentId)
      : await cachedComparisonProducts(ids);
    return new Map(products.map((product) => [product.id, product]));
  } catch (error) {
    if (preview) throw error;
    logger.warn({ event: "pdp_story_comparison_hydration_failed", productId: currentId });
    return new Map();
  }
}
