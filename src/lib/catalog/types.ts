export interface CategoryDiscoveryEntity {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  parentId: string | null;
  displayOrder: number;
}

export interface BrandDiscoveryEntity {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  logo: {
    objectKey: string;
    altText: string | null;
  } | null;
}

import type { ProductCardSpec } from "./card-specs";

export interface ProductDiscoveryItem {
  id: string;
  name: string;
  slug: string;
  subtitle: string | null;
  brand: {
    name: string;
    slug: string;
  };
  category: {
    name: string;
    slug: string;
  };
  primaryMedia: {
    objectKey: string;
    altText: string | null;
    width: number | null;
    height: number | null;
  } | null;
  startingPriceCents: number;
  /** Whether the displayed offer can be sold. */
  hasSellableStock?: boolean;
  /** A sellable sibling exists outside the selected price range. */
  hasStockOutsidePrice?: boolean;
  offerVariant?: { title: string; selection: string };
  /** Resolved from the product's own specification values; absent when the reader has none. */
  specs?: ProductCardSpec[];
  /** Up to three public photos for the card's hover scrub, the card image first. */
  gallery?: ProductCardImage[];
  /** Reference price of the starting variant; the card strikes it through only when it is higher. */
  compareAtPriceCents?: number | null;
  /** Set only when the product sells exactly one active variant, so a card can add it directly. */
  singleVariantId?: string | null;
  /** Colours of its active variants, in display order; empty when it is sold in one colour. */
  colors?: ProductCardColor[];
}

export interface ProductCardColor {
  name: string;
  /** Value for the product page's `?color=` parameter, which preselects this colour. */
  variantSlug: string;
}

export interface ProductCardImage {
  objectKey: string;
  altText: string | null;
}

export interface PaginationOptions {
  page: number;
  pageSize: number;
  highlightSellableStock?: boolean;
}

export interface ShowcaseOptions {
  inStockOnly?: boolean;
  categorySlug?: string;
  productSlugs?: readonly string[];
}

export interface PaginatedResult<T> {
  items: T[];
  totalItems: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export const CATALOG_PAGE_SIZE = 12;

export type {
  BrandFacetOption,
  CategoryFacetOption,
  DiscoveryFilterState,
  DiscoverySort,
  DiscoveryFacets,
  ValidatedSpecificationSchema,
  TechnicalFacet,
  TechnicalEnumFacet,
  TechnicalNumberFacet,
  TechnicalBooleanFacet,
  SpecificationEnumOption,
  AppliedFilterChip,
} from "@/lib/discovery-filters/types";

export * from "./product-detail-types";
