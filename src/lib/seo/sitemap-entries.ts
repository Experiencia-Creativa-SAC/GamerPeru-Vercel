import "server-only";
import { and, eq } from "drizzle-orm";
import type { MetadataRoute } from "next";
import { APP_CONFIG } from "@/config/app";
import { COOKIE_POLICY } from "@/content/legal/cookies";
import { PRIVACY_POLICY } from "@/content/legal/privacy";
import { RETURNS_PATH } from "@/content/legal/returns";
import { SHIPPING_PATH } from "@/content/legal/shipping";
import { TERMS_OF_SERVICE } from "@/content/legal/terms";
import { BUYING_GUIDES } from "@/content/guides";
import { SOFTWARE_KIND_PAGES } from "@/content/software/kinds";
import { db } from "@/db";
import { brands, categories, products } from "@/db/schema";
import { readBlogSitemap } from "@/lib/blog/sitemap";
import { cacheCatalogQuery } from "@/lib/catalog/catalog-cache";
import { resolveCatalogReaderMode } from "@/lib/catalog/resolve-reader-mode";
import { buyingGuidePath } from "@/lib/guides/guide-seo";
import { MOUSE_RECOMMENDER_PATH } from "@/lib/mouse-recommender/model";
import { logger } from "@/lib/logger";

const ORIGIN = `https://${APP_CONFIG.canonicalHost}`;

/** Indexable pages that exist regardless of catalog state. */
export function staticSitemapPaths(): string[] {
  return [
    "/",
    "/productos",
    MOUSE_RECOMMENDER_PATH,
    "/buscar",
    "/soporte",
    "/soporte/preguntas-frecuentes",
    "/soporte/contacto",
    "/soporte/distribuidores",
    "/soporte/tienda-oficial",
    "/software",
    ...SOFTWARE_KIND_PAGES.map((page) => `/software/${page.kind}`),
    ...BUYING_GUIDES.map((guide) => buyingGuidePath(guide.slug)),
    ...[PRIVACY_POLICY, TERMS_OF_SERVICE, COOKIE_POLICY].map((doc) => `/legal/${doc.slug}`),
    RETURNS_PATH,
    SHIPPING_PATH,
  ];
}

interface CatalogSitemapRows {
  categories: { slug: string; updatedAt: Date | string }[];
  brands: { slug: string; updatedAt: Date | string }[];
  products: { slug: string; updatedAt: Date | string }[];
}

const readCatalogSitemapRows = cacheCatalogQuery(
  "catalog-sitemap-rows",
  async (): Promise<CatalogSitemapRows> => {
    const [categoryRows, brandRows, productRows] = await Promise.all([
      db
        .select({ slug: categories.slug, updatedAt: categories.updatedAt })
        .from(categories)
        .where(eq(categories.status, "PUBLISHED")),
      db
        .select({ slug: brands.slug, updatedAt: brands.updatedAt })
        .from(brands)
        .where(eq(brands.status, "PUBLISHED")),
      db
        .select({ slug: products.slug, updatedAt: products.updatedAt })
        .from(products)
        .innerJoin(brands, eq(brands.id, products.brandId))
        .innerJoin(categories, eq(categories.id, products.categoryId))
        .where(
          and(
            eq(products.status, "PUBLISHED"),
            eq(brands.status, "PUBLISHED"),
            eq(categories.status, "PUBLISHED")
          )
        ),
    ]);
    return { categories: categoryRows, brands: brandRows, products: productRows };
  }
);

function toEntries(
  prefix: string,
  rows: { slug: string; updatedAt: Date | string }[]
): MetadataRoute.Sitemap {
  // Cached rows come back from JSON, so dates may arrive as strings.
  return rows.map((row) => ({
    url: `${ORIGIN}${prefix}/${row.slug}`,
    lastModified: new Date(row.updatedAt),
  }));
}

/**
 * Static pages plus published catalog entries and articles. A reader failure only removes
 * that reader's entries from this regeneration.
 */
export async function buildSitemap(): Promise<MetadataRoute.Sitemap> {
  const staticEntries: MetadataRoute.Sitemap = staticSitemapPaths().map((path) => ({
    url: `${ORIGIN}${path}`,
  }));

  if (resolveCatalogReaderMode() === "e2e-fixture") return staticEntries;

  const [rows, articles] = await Promise.all([
    readCatalogSitemapRows().catch(() => null),
    readBlogSitemap().catch(() => {
      logger.warn({ event: "blog_sitemap_reader_failed" });
      return [];
    }),
  ]);
  return [
    ...staticEntries,
    ...(rows
      ? [
          ...toEntries("/categorias", rows.categories),
          ...toEntries("/marcas", rows.brands),
          ...toEntries("/productos", rows.products),
        ]
      : []),
    ...toEntries("/blog", articles),
  ];
}

/** Private, transactional and API paths crawlers should not index. */
export const ROBOTS_DISALLOW = ["/admin", "/api/", "/cuenta", "/checkout", "/carrito", "/auth/"];

export function buildRobots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ROBOTS_DISALLOW }],
    sitemap: `${ORIGIN}/sitemap.xml`,
    host: ORIGIN,
  };
}
