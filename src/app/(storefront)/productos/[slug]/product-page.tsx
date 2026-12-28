import React from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Check } from "lucide-react";
import Link from "@/components/app-link";
import {
  getCommercialBuyingGuide,
  getCommercialRelatedSlugs,
} from "@/content/seo/commercial-catalog";
import { getCachedProduct, getCachedStoryRelatedProducts } from "@/lib/catalog/cached-queries";
import {
  findProductVariant,
  resolveProductDefaultVariant,
} from "@/lib/catalog/product-variant-selection";
import { buildProductMetadata } from "@/lib/catalog/pdp-seo";
import {
  CommerceHeroContainer,
  ProductBreadcrumb,
  ProductJsonLd,
  buildSpecRows,
  type CommerceHeroProjection,
} from "@/components/product-detail";
import { PdpReviews } from "@/components/product-detail/pdp-reviews";
import { PDP_SPEC_GRID_LIMIT } from "@/components/product-detail/pdp-spec-grid";
import { PdpTechnicalDetails } from "@/components/product-detail/pdp-technical-details";
import {
  EMPTY_PRODUCT_PDP_CONFIG,
  hasPdpRecommendationContent,
  projectPdpVariants,
} from "@/lib/catalog/product-pdp-config";
import { buildMousePdpSpecifications } from "@/lib/catalog/mouse-pdp-specifications";
import { MOUSE_SPEC_CATEGORY } from "@/lib/catalog/mouse-specifications";
import { getPreviewExtras } from "@/components/product-detail/pdp-preview-extras";
import { resolveCatalogReaderMode } from "@/lib/catalog/resolve-reader-mode";
import { getPublicDeliveryOptions } from "@/lib/checkout/delivery-presentation-reader";
import { getApprovedProductReviews } from "@/lib/reviews/reader";
import { ProductStoryRenderer } from "@/components/product-story";
import { loadStoryComparisonProducts } from "@/lib/catalog/product-comparison-reader";
import styles from "./page.module.css";

async function getSelection(slug: string, selection?: string) {
  const product = await getCachedProduct(slug);
  if (!product || product.variants.length === 0) notFound();
  const pdpConfig = product.pdpConfig ?? EMPTY_PRODUCT_PDP_CONFIG;
  const variants = projectPdpVariants(product.variants, pdpConfig);
  const selected = selection
    ? findProductVariant(variants, selection)
    : resolveProductDefaultVariant(product.slug, variants);
  if (!selected) notFound();
  return { product, pdpConfig, variants, selected };
}

export async function productMetadata(slug: string, selection?: string): Promise<Metadata> {
  const { product } = await getSelection(slug, selection);
  return buildProductMetadata(product);
}

export async function renderProductPage(
  slug: string,
  selection?: string
): Promise<React.JSX.Element> {
  const { product, pdpConfig, variants, selected } = await getSelection(slug, selection);
  const description = product.description?.trim();
  const buyingGuide = getCommercialBuyingGuide(product.category.slug);
  const recommendation = pdpConfig.recommendation;
  const showRecommendation = recommendation.enabled && hasPdpRecommendationContent(recommendation);
  const catalogMode = resolveCatalogReaderMode();
  const storyRelatedSlugs = new Set(
    product.story?.blocks.flatMap((block) =>
      block.type === "related_products"
        ? (block.payload.productSlugs ?? []).map((slug) => slug.trim())
        : []
    )
  );
  storyRelatedSlugs.delete("");
  storyRelatedSlugs.delete(product.slug);
  const editorialSlugs = getCommercialRelatedSlugs(product.slug).filter(
    (slug) => !storyRelatedSlugs.has(slug)
  );
  const relatedSlugs = [...storyRelatedSlugs, ...editorialSlugs];
  const [deliveryOptions, { reviews, summary: reviewSummary }, relatedProducts] = await Promise.all(
    [
      catalogMode !== "postgres"
        ? []
        : getPublicDeliveryOptions().catch(() => {
            console.error("No se pudieron cargar las modalidades públicas de entrega.");
            return [];
          }),
      getApprovedProductReviews(product.id),
      relatedSlugs.length ? getCachedStoryRelatedProducts(relatedSlugs, product.id) : [],
    ]
  );
  const comparisonProducts =
    product.story && pdpConfig.contentSections.includes("story")
      ? await loadStoryComparisonProducts(product.id, product.story.blocks)
      : undefined;

  // Narrow Client Component projection: strictly excludes specifications and story
  const heroProjection: CommerceHeroProjection = {
    product: {
      id: product.id,
      name: product.name,
      slug: product.slug,
      subtitle: product.subtitle,
      pdpConfig: {
        // Stars come from approved reviews only, never from numbers typed in the editor.
        rating: {
          enabled: reviewSummary.count > 0,
          average: reviewSummary.average,
          count: reviewSummary.count,
        },
        gift: pdpConfig.gift,
        support: pdpConfig.support,
        highlightsEnabled: pdpConfig.highlightsEnabled,
      },
    },
    brand: {
      name: product.brand.name,
      slug: product.brand.slug,
    },
    deliveryOptions,
    variants,
    selectedVariantId: selected.id,
    primaryMedia: product.primaryMedia,
    media: product.media,
  };

  const specRows = product.specifications ? buildSpecRows(product.specifications) : [];
  const mouseSpecifications =
    product.category.slug === MOUSE_SPEC_CATEGORY
      ? buildMousePdpSpecifications(product.specifications, pdpConfig, heroProjection.variants)
      : undefined;
  // One template for every category (mouses, teclados, mousepads, audio…);
  // only the showcase extras vary with the product type.
  const previewExtras =
    catalogMode === "dev-preview" ? getPreviewExtras(product.category.slug) : null;

  const relatedProductsMap = new Map(relatedProducts.map((p) => [p.slug, p]));
  const editorialProducts = editorialSlugs.flatMap((slug) => relatedProductsMap.get(slug) ?? []);

  return (
    <main className={styles.page} data-testid="product-detail-page">
      <div className={styles.pageWrapper}>
        <ProductBreadcrumb category={product.category} productName={product.name} />
        <ProductJsonLd
          product={product}
          rating={reviewSummary}
          selection={selected}
          variants={variants}
        />

        <CommerceHeroContainer
          projection={heroProjection}
          specHighlights={mouseSpecifications ? undefined : specRows}
          mouseSpecifications={mouseSpecifications}
          previewContents={previewExtras?.packageContents}
          accessories={pdpConfig.accessories.enabled ? product.accessories : undefined}
          details={
            !mouseSpecifications && (
              <PdpTechnicalDetails
                config={pdpConfig}
                specRows={specRows}
                highlightedKeys={
                  pdpConfig.highlightsEnabled !== false
                    ? specRows.slice(0, PDP_SPEC_GRID_LIMIT).map((row) => row.key)
                    : []
                }
                previewContents={previewExtras?.packageContents}
              />
            )
          }
        />
      </div>

      {(Boolean(description) || showRecommendation) && (
        <div className={styles.pageWrapper}>
          <div className={description && showRecommendation ? styles.productOverview : undefined}>
            {description && (
              <section aria-labelledby="product-description-heading">
                <h2 id="product-description-heading" className={styles.descriptionTitle}>
                  Descripción del producto
                </h2>
                <p className={styles.descriptionText}>{description}</p>
              </section>
            )}
            {showRecommendation && (
              <section
                className={styles.recommendation}
                aria-labelledby="product-recommendation-heading"
              >
                <h2 id="product-recommendation-heading">Recomendación Gamer Perú</h2>
                <h3>{recommendation.heading}</h3>
                {recommendation.intro && <p>{recommendation.intro}</p>}
                <ul role="list">
                  {recommendation.points.map((point, index) => (
                    <li key={index}>
                      <Check size={18} aria-hidden="true" />
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>
      )}

      {(buyingGuide !== undefined || editorialProducts.length > 0) && (
        <nav className={styles.pageWrapper} aria-label="Ayuda para elegir">
          <ul className={styles.buyingGuideLinks}>
            {buyingGuide && (
              <li>
                <Link href={buyingGuide.href}>{buyingGuide.label}</Link>
              </li>
            )}
            {editorialProducts.map(({ slug, name }) => (
              <li key={slug}>
                <Link href={`/productos/${slug}`}>Ver {name}</Link>
              </li>
            ))}
          </ul>
        </nav>
      )}

      {pdpConfig.contentSections.map((section) =>
        section === "reviews" ? (
          <div key="reviews" className={styles.pageWrapper}>
            <PdpReviews
              productId={product.id}
              productName={product.name}
              reviews={reviews}
              summary={reviewSummary}
            />
          </div>
        ) : product.story ? (
          <ProductStoryRenderer
            key="story"
            story={product.story}
            currentProductId={product.id}
            productName={product.name}
            relatedProductsMap={relatedProductsMap}
            comparisonProducts={comparisonProducts}
          />
        ) : null
      )}
    </main>
  );
}
