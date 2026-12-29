import type {
  BrandDiscoveryEntity,
  BrandFacetOption,
  CategoryDiscoveryEntity,
  CategoryFacetOption,
  DiscoveryFacets,
  DiscoveryFilterState,
  PaginatedResult,
  PaginationOptions,
  ProductDiscoveryItem,
  ShowcaseOptions,
  ValidatedSpecificationSchema,
} from "./types";

export interface CatalogDiscoveryReader {
  getPublishedCategoryBySlug(slug: string): Promise<CategoryDiscoveryEntity | null>;
  getPublishedBrandBySlug(slug: string): Promise<BrandDiscoveryEntity | null>;
  getCategorySpecificationSchema(categoryId: string): Promise<ValidatedSpecificationSchema | null>;
  getCategoryDiscoveryFacets(
    categoryId: string,
    schema: ValidatedSpecificationSchema | null
  ): Promise<DiscoveryFacets>;
  getBrandCategoryFacetOptions(brandId: string): Promise<CategoryFacetOption[]>;
  getBrandDiscoveryFacets(
    brandId: string,
    baseCategories: CategoryFacetOption[],
    selectedCategoryId: string | null,
    schema: ValidatedSpecificationSchema | null
  ): Promise<DiscoveryFacets>;
  getPublishedProductsByCategory(
    categoryId: string,
    pagination: PaginationOptions,
    filterState?: DiscoveryFilterState,
    schema?: ValidatedSpecificationSchema | null
  ): Promise<PaginatedResult<ProductDiscoveryItem>>;
  /** Published products across every category, featured first; used by the home showcase. */
  getShowcaseProducts(limit: number, options?: ShowcaseOptions): Promise<ProductDiscoveryItem[]>;
  getPublishedProductsByBrand(
    brandId: string,
    pagination: PaginationOptions,
    filterState?: DiscoveryFilterState,
    schema?: ValidatedSpecificationSchema | null
  ): Promise<PaginatedResult<ProductDiscoveryItem>>;
  /** Brands with published products, with their logos; the home page's brand strip. */
  getShowcaseBrands(): Promise<BrandDiscoveryEntity[]>;
  /** Brands and categories that have published products: the base filters of the full catalog. */
  getCatalogFacetOptions(): Promise<{
    brands: BrandFacetOption[];
    categories: CategoryFacetOption[];
  }>;
  /** Published products across every category and brand; backs the "all products" listing. */
  getPublishedProducts(
    pagination: PaginationOptions,
    filterState?: DiscoveryFilterState,
    schema?: ValidatedSpecificationSchema | null
  ): Promise<PaginatedResult<ProductDiscoveryItem>>;
}

export type { ProductDetailReader } from "./product-detail-reader";
export { getCatalogReader, getProductDetailReader } from "./get-reader";
