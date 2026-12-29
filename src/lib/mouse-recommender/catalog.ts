import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { cacheCatalogQuery } from "@/lib/catalog/catalog-cache";
import { buildMousePdpSpecifications } from "@/lib/catalog/mouse-pdp-specifications";
import { MOUSE_SPEC_CATEGORY, parseMouseLegacyValue } from "@/lib/catalog/mouse-specifications";
import { sellableVariantUnits } from "@/lib/catalog/postgres-product-detail-queries";
import type { ProductVariantDetail } from "@/lib/catalog/product-detail-types";
import { formatDimensions, parseProductPdpConfig } from "@/lib/catalog/product-pdp-config";
import { buildVariantHref, variantUrlSlug } from "@/lib/catalog/product-variant-selection";
import { validateSpecificationSchema } from "@/lib/discovery-filters/schema-validation";
import { resolvePublicMediaUrl } from "@/lib/media/resolve-public-media-url";
import { getMouseEvidence } from "./evidence";
import {
  MOUSE_CATALOG_MAX_AGE_SECONDS,
  type MouseCatalogSnapshot,
  type MouseOffer,
  type MouseShape,
  type MouseWeight,
} from "./model";

interface CatalogVariant extends ProductVariantDetail {
  imageKey: string | null;
}

interface CatalogRow {
  id: string;
  slug: string;
  name: string;
  brand: string;
  category_id: string;
  pdp_config: unknown;
  schema_id: string | null;
  schema_version: number | null;
  fields: unknown;
  specs: Record<string, unknown> | null;
  variants: CatalogVariant[];
}

type Evidence = ReturnType<typeof getMouseEvidence>;

function getWeight(value: string | null, evidence: Evidence): MouseWeight | null {
  const current = value && parseMouseLegacyValue("peso", value);
  if (!current || typeof current.value !== "number") return null;
  const catalog = { grams: current.value, tolerance: current.tolerance ?? null };
  if (evidence.weightConflict) {
    return {
      ...catalog,
      status: "conflict",
      comparableUpperBound: null,
      note: evidence.weightConflict,
    };
  }
  const proof = evidence.weight;
  if (
    proof?.grams !== catalog.grams ||
    (catalog.tolerance !== null && proof.tolerance !== catalog.tolerance)
  ) {
    return { ...catalog, status: "recorded", comparableUpperBound: null };
  }
  return {
    grams: proof.grams,
    tolerance: proof.tolerance ?? null,
    status: "verified",
    comparableUpperBound:
      proof.comparable && proof.tolerance !== undefined ? proof.grams + proof.tolerance : null,
    ...(proof.note ? { note: proof.note } : {}),
  };
}

function dimensionValues(value: string | undefined): number[] | null {
  const match = value
    ?.trim()
    .match(
      /^(\d+(?:[.,]\d+)?)\s*(?:mm)?\s*[×x*]\s*(\d+(?:[.,]\d+)?)\s*(?:mm)?\s*[×x*]\s*(\d+(?:[.,]\d+)?)\s*(?:mm)?$/i
    );
  if (!match) return null;
  const values = match.slice(1).map((part) => Number(part.replace(",", ".")));
  return values.every((number) => number > 0 && number <= 3000) ? values : null;
}

function dimensions(value: string | undefined, evidence: Evidence): MouseOffer["dimensions"] {
  const values = dimensionValues(value);
  if (!values) return null;
  const proof = dimensionValues(evidence.dimensions);
  return {
    label: values.map((number) => String(number).replace(".", ",")).join(" × ") + " mm",
    verified: Boolean(proof && values.every((number, index) => number === proof[index])),
  };
}

function shape(value: string | undefined, evidence: Evidence): MouseOffer["shape"] {
  if (!value) return null;
  const parsed = parseMouseLegacyValue("forma", value)?.value;
  const canonical: MouseShape | null =
    parsed === "simetrico" ? "symmetrical" : parsed === "ergonomico" ? "ergonomic" : null;
  return canonical ? { value: canonical, verified: canonical === evidence.shape } : null;
}

function projectOffers(row: CatalogRow): MouseOffer[] {
  const config = parseProductPdpConfig(row.pdp_config);
  const schema =
    row.schema_id && row.schema_version !== null
      ? validateSpecificationSchema({
          id: row.schema_id,
          categoryId: row.category_id,
          schemaVersion: row.schema_version,
          fieldDefinitions: row.fields,
        })
      : null;
  const specification = schema && row.specs ? { schema, specValues: row.specs } : null;
  // The batch deliberately leaves out the shipping weight used as the PDP's last fallback.
  const presentation = buildMousePdpSpecifications(specification, config, row.variants);
  const selectionCounts = new Map<string, number>();
  for (const variant of row.variants) {
    const selection = variantUrlSlug(variant);
    selectionCounts.set(selection, (selectionCounts.get(selection) ?? 0) + 1);
  }

  const modelKey =
    row.variants.map(({ sku }) => getMouseEvidence(row.slug, sku).modelKey).find(Boolean) ?? row.id;
  const onlySize =
    config.sizeGuide.enabled && config.sizeGuide.sizes.length === 1
      ? config.sizeGuide.sizes[0]
      : null;
  const guideDimensions = onlySize ? formatDimensions(onlySize) : null;
  const offers: MouseOffer[] = [];
  for (const variant of row.variants) {
    if (!variant.inStock || !Number.isSafeInteger(variant.priceCents) || variant.priceCents <= 0)
      continue;
    const selection = variantUrlSlug(variant);
    if (!/^[a-z0-9][a-z0-9-]{0,149}$/.test(selection) || selectionCounts.get(selection) !== 1)
      continue;
    const image = resolvePublicMediaUrl(variant.imageKey);
    if (!image) continue;
    const resolved = presentation.variants[variant.id] ?? presentation.common;
    const evidence = getMouseEvidence(row.slug, variant.sku);
    const dimensionValue = resolved.secondary.find(
      ({ key }) => key === "dimensiones"
    )?.formattedValue;
    const dimensionOmitted = config.mouseSpecSettings?.variants[variant.id]?.dimensiones === null;
    offers.push({
      id: variant.id,
      modelKey,
      model: row.name,
      brand: row.brand,
      variant: variant.title,
      href: buildVariantHref(
        "https://gamerperu.com/productos/" + encodeURIComponent(row.slug),
        variant
      ),
      image,
      priceCents: variant.priceCents,
      inStock: true,
      weight: getWeight(resolved.weight, evidence),
      shape: shape(
        resolved.highlights.find(({ key }) => key === "forma")?.formattedValue,
        evidence
      ),
      dimensions: dimensions(
        dimensionOmitted ? undefined : (dimensionValue ?? guideDimensions ?? undefined),
        evidence
      ),
      ...(evidence.fit ? { fit: evidence.fit } : {}),
    });
  }
  return offers;
}

async function readMouseCatalog(): Promise<MouseCatalogSnapshot> {
  // Check URL uniqueness against *all* active siblings, including the sold-out ones.
  const rows = (await db.execute(sql`
    SELECT p.id, p.slug, p.name, b.name AS brand, c.id AS category_id, p.pdp_config,
           recorded.id AS schema_id, recorded.schema_version, recorded.field_definitions AS fields,
           CASE WHEN recorded.id IS NOT NULL THEN ps.spec_values END AS specs,
           options.variants
    FROM products p
    JOIN brands b ON b.id = p.brand_id AND b.status = 'PUBLISHED'
    JOIN categories c ON c.id = p.category_id AND c.status = 'PUBLISHED' AND c.slug = ${MOUSE_SPEC_CATEGORY}
    LEFT JOIN product_specifications ps ON ps.product_id = p.id
    LEFT JOIN category_specification_schemas recorded ON recorded.id = ps.schema_id
      AND recorded.schema_version = ps.schema_version AND recorded.category_id = c.id
    CROSS JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object(
        'id', inventory.id, 'productId', p.id, 'sku', inventory.sku, 'title', inventory.title,
        'priceCents', inventory.price_cents, 'compareAtPriceCents', NULL, 'weightGrams', NULL,
        'displayOrder', inventory.display_order, 'status', 'ACTIVE', 'attributes', '{}'::jsonb,
        'inStock', inventory.units > 0, 'imageKey', photo.object_key
      ) ORDER BY inventory.display_order, inventory.created_at, inventory.id) AS variants
      FROM (
        SELECT id, sku, title, price_cents, display_order, created_at, ${sellableVariantUnits} AS units
        FROM product_variants WHERE product_id = p.id AND status = 'ACTIVE'
      ) inventory
      LEFT JOIN LATERAL (
        SELECT ma.object_key
        FROM media_assets ma
        LEFT JOIN product_media pm ON pm.media_asset_id = ma.id
          AND pm.product_id = p.id AND pm.placement = 'GALLERY'
          AND (pm.variant_id IS NULL OR pm.variant_id = inventory.id)
        WHERE inventory.units > 0 AND ma.security_class = 'PUBLIC_MEDIA'
          AND ma.media_type = 'IMAGE' AND ma.deletion_requested_at IS NULL
          AND (pm.id IS NOT NULL OR ma.id = p.primary_media_id)
        ORDER BY
          CASE
            WHEN pm.id IS NOT NULL AND ma.id::text = p.pdp_config->'variants'->(inventory.id::text)->>'mediaAssetId' THEN 0
            WHEN pm.variant_id = inventory.id THEN 1
            WHEN ma.id = p.primary_media_id THEN 2
            ELSE 3
          END,
          pm.display_order, pm.created_at, pm.id, ma.id
        LIMIT 1
      ) photo ON true
      HAVING bool_or(inventory.units > 0)
    ) options
    WHERE p.status = 'PUBLISHED'
    ORDER BY p.id
  `)) as unknown as CatalogRow[];

  return { readAt: Date.now(), offers: rows.flatMap(projectOffers) };
}

export const getMouseCatalog = cacheCatalogQuery(
  "mouse-recommender",
  readMouseCatalog,
  MOUSE_CATALOG_MAX_AGE_SECONDS - 60
);
