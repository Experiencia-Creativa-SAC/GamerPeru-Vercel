import "server-only";
import { and, countDistinct, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import {
  brands,
  categories,
  categorySpecificationSchemas,
  mediaAssets,
  productSpecifications,
  products,
  productVariants,
} from "@/db/schema";
import {
  buildEligibleVariantExistsClause,
  buildProductDiscoveryWhereClause,
  buildProductSortOrderBy,
  eligibleProductVariantConditions,
} from "@/lib/discovery-filters/postgres-predicates";
import type {
  DiscoveryFilterState,
  DiscoverySurface,
  ValidatedSpecificationSchema,
} from "@/lib/discovery-filters/types";
import { offerGallerySql, cardSingleVariantSql, cardVariantColorsSql } from "./card-sql";
import { sellableVariantUnits } from "./postgres-product-detail-queries";
import type { ShowcaseOptions } from "./types";

export function buildPublishedCategoryBySlugQuery(slug: string) {
  return db
    .select({
      id: categories.id,
      name: categories.name,
      slug: categories.slug,
      description: categories.description,
      parentId: categories.parentId,
      displayOrder: categories.displayOrder,
      currentSpecSchemaId: categories.currentSpecSchemaId,
    })
    .from(categories)
    .where(and(eq(categories.slug, slug), eq(categories.status, "PUBLISHED")))
    .limit(1);
}

export function buildPublishedBrandBySlugQuery(slug: string) {
  return db
    .select({
      id: brands.id,
      name: brands.name,
      slug: brands.slug,
      description: brands.description,
      logoObjectKey: mediaAssets.objectKey,
      logoAltText: mediaAssets.altText,
    })
    .from(brands)
    .leftJoin(
      mediaAssets,
      and(
        eq(brands.logoMediaId, mediaAssets.id),
        eq(mediaAssets.securityClass, "PUBLIC_MEDIA"),
        eq(mediaAssets.mediaType, "IMAGE")
      )
    )
    .where(and(eq(brands.slug, slug), eq(brands.status, "PUBLISHED")))
    .limit(1);
}

/** Published brands that sell at least one published product, with their logo, by name. */
export function buildShowcaseBrandsQuery() {
  return db
    .select({
      id: brands.id,
      name: brands.name,
      slug: brands.slug,
      description: brands.description,
      logoObjectKey: mediaAssets.objectKey,
      logoAltText: mediaAssets.altText,
    })
    .from(brands)
    .leftJoin(
      mediaAssets,
      and(
        eq(brands.logoMediaId, mediaAssets.id),
        eq(mediaAssets.securityClass, "PUBLIC_MEDIA"),
        eq(mediaAssets.mediaType, "IMAGE")
      )
    )
    .where(
      and(
        eq(brands.status, "PUBLISHED"),
        sql`EXISTS (
          SELECT 1
          FROM ${products}
          JOIN ${categories} ON ${categories.id} = ${products.categoryId}
          JOIN ${productVariants} ON ${productVariants.productId} = ${products.id}
          WHERE ${products.brandId} = ${brands.id}
            AND ${products.status} = 'PUBLISHED'
            AND ${categories.status} = 'PUBLISHED'
            AND ${productVariants.status} = 'ACTIVE'
        )`
      )
    )
    .orderBy(brands.name);
}

export function buildCategorySpecificationSchemaQuery(categoryId: string) {
  return db
    .select({
      id: categorySpecificationSchemas.id,
      categoryId: categorySpecificationSchemas.categoryId,
      schemaVersion: categorySpecificationSchemas.schemaVersion,
      fieldDefinitions: categorySpecificationSchemas.fieldDefinitions,
      isActive: categorySpecificationSchemas.isActive,
    })
    .from(categorySpecificationSchemas)
    .innerJoin(
      categories,
      and(
        eq(categories.id, categoryId),
        eq(categories.currentSpecSchemaId, categorySpecificationSchemas.id),
        eq(categories.status, "PUBLISHED")
      )
    )
    .where(
      and(
        eq(categorySpecificationSchemas.categoryId, categoryId),
        eq(categorySpecificationSchemas.isActive, true)
      )
    )
    .limit(1);
}

/** Brands with published products in a category, or across the whole catalog when it is null. */
export function buildCategoryBrandFacetOptionsQuery(categoryId: string | null) {
  return db
    .select({
      id: brands.id,
      name: brands.name,
      slug: brands.slug,
    })
    .from(brands)
    .where(
      and(
        eq(brands.status, "PUBLISHED"),
        sql`EXISTS (
          SELECT 1
          FROM ${products}
          JOIN ${categories} ON ${categories.id} = ${products.categoryId}
          JOIN ${productVariants} ON ${productVariants.productId} = ${products.id}
          WHERE ${products.brandId} = ${brands.id}
            ${categoryId ? sql`AND ${products.categoryId} = ${categoryId}` : sql``}
            AND ${products.status} = 'PUBLISHED'
            AND ${categories.status} = 'PUBLISHED'
            AND ${productVariants.status} = 'ACTIVE'
        )`
      )
    )
    .orderBy(brands.name);
}

/** Categories with published products of a brand, or across the whole catalog when it is null. */
export function buildBrandCategoryFacetOptionsQuery(brandId: string | null) {
  return db
    .select({
      id: categories.id,
      name: categories.name,
      slug: categories.slug,
    })
    .from(categories)
    .where(
      and(
        eq(categories.status, "PUBLISHED"),
        sql`EXISTS (
          SELECT 1
          FROM ${products}
          JOIN ${brands} ON ${brands.id} = ${products.brandId}
          JOIN ${productVariants} ON ${productVariants.productId} = ${products.id}
          WHERE ${products.categoryId} = ${categories.id}
            ${brandId ? sql`AND ${products.brandId} = ${brandId}` : sql``}
            AND ${products.status} = 'PUBLISHED'
            AND ${brands.status} = 'PUBLISHED'
            AND ${productVariants.status} = 'ACTIVE'
        )`
      )
    )
    .orderBy(categories.name);
}

export function buildTechnicalRepresentedSpecValuesQuery(
  categoryId: string,
  brandId?: string | null
) {
  const whereConditions = [
    eq(products.categoryId, categoryId),
    eq(products.status, "PUBLISHED"),
    eq(brands.status, "PUBLISHED"),
    eq(categories.status, "PUBLISHED"),
    buildEligibleVariantExistsClause(null, null),
  ];

  if (brandId) {
    whereConditions.push(eq(products.brandId, brandId));
  }

  return db
    .select({
      specValues: productSpecifications.specValues,
    })
    .from(productSpecifications)
    .innerJoin(products, eq(products.id, productSpecifications.productId))
    .innerJoin(brands, and(eq(brands.id, products.brandId), eq(brands.status, "PUBLISHED")))
    .innerJoin(
      categories,
      and(eq(categories.id, products.categoryId), eq(categories.status, "PUBLISHED"))
    )
    .innerJoin(
      categorySpecificationSchemas,
      and(
        eq(categorySpecificationSchemas.id, productSpecifications.schemaId),
        eq(categorySpecificationSchemas.categoryId, products.categoryId),
        eq(categorySpecificationSchemas.schemaVersion, productSpecifications.schemaVersion)
      )
    )
    .where(and(...whereConditions));
}

const UNFILTERED_STATE: Omit<DiscoveryFilterState, "page"> = {
  brands: [],
  categories: [],
  price: { minCents: null, maxCents: null },
  technical: {},
  sort: null,
};

export function buildCategoryFilteredProductCountQuery(
  categoryId: string,
  filterState?: DiscoveryFilterState,
  schema?: ValidatedSpecificationSchema | null
) {
  return buildDiscoveryProductCountQuery({ categoryId }, filterState, schema);
}

export function buildBrandFilteredProductCountQuery(
  brandId: string,
  filterState?: DiscoveryFilterState,
  schema?: ValidatedSpecificationSchema | null
) {
  return buildDiscoveryProductCountQuery({ brandId }, filterState, schema);
}

/** Published products across every category and brand, filtered by the discovery state. */
export function buildCatalogProductCountQuery(
  filterState?: DiscoveryFilterState,
  schema?: ValidatedSpecificationSchema | null
) {
  return buildDiscoveryProductCountQuery({}, filterState, schema);
}

function buildDiscoveryProductCountQuery(
  scope: { categoryId?: string; brandId?: string },
  filterState?: DiscoveryFilterState,
  schema?: ValidatedSpecificationSchema | null
) {
  const state: DiscoveryFilterState = filterState ?? { ...UNFILTERED_STATE, page: 1 };

  const whereClause = buildProductDiscoveryWhereClause(state, {
    ...scope,
    validatedSchema: schema ?? null,
  });

  return db
    .select({
      count: countDistinct(products.id),
    })
    .from(products)
    .innerJoin(brands, and(eq(products.brandId, brands.id), eq(brands.status, "PUBLISHED")))
    .innerJoin(
      categories,
      and(eq(products.categoryId, categories.id), eq(categories.status, "PUBLISHED"))
    )
    .where(whereClause);
}

interface DiscoveryProductsQueryOptions {
  scope: { categoryId?: string; brandId?: string; productIds?: readonly string[] };
  surface: DiscoverySurface;
  page: number;
  pageSize: number;
  filterState?: DiscoveryFilterState;
  schema?: ValidatedSpecificationSchema | null;
  highlightSellableStock?: boolean;
  /** Ordering applied ahead of the requested sort. */
  leadingOrder?: SQL[];
  productWhere?: SQL;
}

/** Card rows for a discovery surface: the shape every product card on the storefront reads. */
export function buildDiscoveryProductsQuery({
  scope,
  surface,
  page,
  pageSize,
  filterState,
  schema,
  highlightSellableStock = false,
  leadingOrder = [],
  productWhere,
}: DiscoveryProductsQueryOptions) {
  const safePage = Math.max(1, Math.trunc(page));
  const safePageSize = Math.max(1, Math.trunc(pageSize));
  const offset = (safePage - 1) * safePageSize;

  const state: DiscoveryFilterState = filterState ?? { ...UNFILTERED_STATE, page: safePage };

  const whereClause = buildProductDiscoveryWhereClause(state, {
    ...scope,
    validatedSchema: schema ?? null,
    hasMatchingVariantJoin: true,
  });

  const { minCents, maxCents } = state.price;
  // One offer supplies price, compare-at and availability. Prefer available offers at the
  // matching price range, then fall back to the cheapest active offer to show an out-of-stock price.
  const matchingOffer = db
    .select({
      variantId: sql<string>`${productVariants.id}`.as("offer_variant_id"),
      title: sql<string>`${productVariants.title}`.as("offer_variant_title"),
      priceCents: productVariants.priceCents,
      compareAtPriceCents: productVariants.compareAtPriceCents,
      inStock: (state.inStockOnly
        ? sql<boolean>`true`
        : sql<boolean>`${sellableVariantUnits} > 0`
      ).as("offer_in_stock"),
    })
    .from(productVariants)
    .where(and(...eligibleProductVariantConditions(minCents, maxCents, state.inStockOnly)))
    .orderBy((offer) => [
      desc(offer.inStock),
      productVariants.priceCents,
      sql`${productVariants.compareAtPriceCents} DESC NULLS LAST`,
      productVariants.displayOrder,
      productVariants.id,
    ])
    .limit(1)
    .as("matching_offer");
  const variantId = sql`${matchingOffer.variantId}`;
  const startingPriceSql = sql<number>`${matchingOffer.priceCents}`;

  const orderByClauses = buildProductSortOrderBy(
    state.sort,
    surface,
    minCents,
    maxCents,
    startingPriceSql
  );
  const hasSellableStock = sql<boolean>`${matchingOffer.inStock}`.as("has_sellable_stock");
  const hasStockOutsidePrice =
    (minCents !== null || maxCents !== null) && !state.inStockOnly
      ? sql<boolean>`CASE WHEN ${matchingOffer.inStock} THEN false ELSE ${buildEligibleVariantExistsClause(null, null, true)} END`
      : sql<boolean>`false`;

  const query = db
    .select({
      id: products.id,
      name: products.name,
      slug: products.slug,
      hasSellableStock,
      hasStockOutsidePrice,
      offerVariantId: matchingOffer.variantId,
      offerVariantTitle: matchingOffer.title,
      subtitle: products.subtitle,
      brandName: brands.name,
      brandSlug: brands.slug,
      categoryName: categories.name,
      categorySlug: categories.slug,
      primaryMediaKey: mediaAssets.objectKey,
      primaryMediaAlt: mediaAssets.altText,
      primaryMediaWidth: mediaAssets.width,
      primaryMediaHeight: mediaAssets.height,
      startingPriceCents: startingPriceSql.mapWith(Number),
      compareAtPriceCents: matchingOffer.compareAtPriceCents,
      gallery: offerGallerySql(variantId),
      singleVariantId: cardSingleVariantSql,
      variantColors: cardVariantColorsSql,
      specValues: productSpecifications.specValues,
      specFieldDefinitions: categorySpecificationSchemas.fieldDefinitions,
    })
    .from(products)
    .innerJoin(brands, and(eq(products.brandId, brands.id), eq(brands.status, "PUBLISHED")))
    .innerJoin(
      categories,
      and(eq(products.categoryId, categories.id), eq(categories.status, "PUBLISHED"))
    )
    .innerJoinLateral(matchingOffer, sql`true`)
    .leftJoin(
      mediaAssets,
      and(
        eq(mediaAssets.id, products.primaryMediaId),
        sql`NOT EXISTS (SELECT 1 FROM product_media sibling
          WHERE sibling.product_id = ${products.id} AND sibling.media_asset_id = ${mediaAssets.id}
          AND sibling.variant_id IS NOT NULL AND sibling.variant_id <> ${variantId})`,
        sql`${mediaAssets.deletionRequestedAt} IS NULL`,
        eq(mediaAssets.securityClass, "PUBLIC_MEDIA"),
        eq(mediaAssets.mediaType, "IMAGE")
      )
    )
    .leftJoin(productSpecifications, eq(productSpecifications.productId, products.id))
    .leftJoin(
      categorySpecificationSchemas,
      and(
        eq(categorySpecificationSchemas.categoryId, products.categoryId),
        eq(categorySpecificationSchemas.isActive, true)
      )
    );

  return query
    .where(and(whereClause, productWhere))
    .orderBy((row) => [
      ...leadingOrder,
      ...(highlightSellableStock && state.sort === null ? [desc(row.hasSellableStock)] : []),
      ...orderByClauses,
    ])
    .limit(safePageSize)
    .offset(offset);
}

export function buildCategoryFilteredProductsQuery(
  categoryId: string,
  page: number,
  pageSize: number,
  filterState?: DiscoveryFilterState,
  schema?: ValidatedSpecificationSchema | null,
  highlightSellableStock = false
) {
  return buildDiscoveryProductsQuery({
    scope: { categoryId },
    surface: "category",
    page,
    pageSize,
    filterState,
    schema,
    highlightSellableStock,
  });
}

export function buildBrandFilteredProductsQuery(
  brandId: string,
  page: number,
  pageSize: number,
  filterState?: DiscoveryFilterState,
  schema?: ValidatedSpecificationSchema | null,
  highlightSellableStock = false
) {
  return buildDiscoveryProductsQuery({
    scope: { brandId },
    surface: "brand",
    page,
    pageSize,
    filterState,
    schema,
    highlightSellableStock,
  });
}

/** Card rows for the full catalog listing, filtered and sorted like any discovery surface. */
export function buildCatalogProductsQuery(
  page: number,
  pageSize: number,
  filterState?: DiscoveryFilterState,
  schema?: ValidatedSpecificationSchema | null
) {
  return buildDiscoveryProductsQuery({
    scope: {},
    surface: "search",
    page,
    pageSize,
    filterState,
    schema,
    highlightSellableStock: true,
  });
}

/** Published products across every category, featured ones first, then newest. */
export function buildShowcaseProductsQuery(limit: number, options: ShowcaseOptions = {}) {
  return buildDiscoveryProductsQuery({
    scope: {},
    surface: "search",
    page: 1,
    pageSize: limit,
    filterState: { ...UNFILTERED_STATE, page: 1, inStockOnly: options.inStockOnly },
    productWhere: and(
      options.productSlugs ? inArray(products.slug, [...options.productSlugs]) : undefined,
      options.categorySlug ? eq(categories.slug, options.categorySlug) : undefined
    ),
    leadingOrder: options.productSlugs ? [] : [desc(products.isFeatured)],
  });
}

/** Card rows for specific products (e.g. a customer's wishlist), still limited to published ones. */
export function buildPublishedProductsByIdsQuery(productIds: readonly string[]) {
  return buildDiscoveryProductsQuery({
    scope: { productIds },
    surface: "search",
    page: 1,
    pageSize: productIds.length,
  });
}
