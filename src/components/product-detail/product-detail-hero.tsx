"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { MotionConfig } from "framer-motion";
import { useAnalyticsConsent } from "@/lib/analytics/consent";
import { trackItemView } from "@/lib/analytics/ga4";
import { analyticsItem } from "@/lib/analytics/payload";
import type { ProductVariantDetail } from "@/lib/catalog/product-detail-types";
import type { MousePdpSpecifications } from "@/lib/catalog/mouse-pdp-specifications";
import type { FormattedSpecRow } from "./hardware-specifications";
import type { PdpAccessory } from "./pdp-accessories";
import type { CommerceHeroProjection } from "./types";
import {
  buildEligibleGallery,
  ProductMediaGallery,
  resolveDefaultFocusedIndex,
} from "./product-media-gallery";
import { ProductCommercePanel } from "./product-commerce-panel";
import { PdpTechnicalDetails } from "./pdp-technical-details";
import {
  buildVariantHref,
  resolveCanonicalDefaultVariant,
} from "@/lib/catalog/product-variant-selection";
import styles from "./product-detail-hero.module.css";

export { resolveCanonicalDefaultVariant } from "@/lib/catalog/product-variant-selection";

export interface ProductDetailHeroProps {
  projection: CommerceHeroProjection;
  specHighlights?: FormattedSpecRow[];
  mouseSpecifications?: MousePdpSpecifications;
  previewContents?: string[];
  accessories?: PdpAccessory[];
  details?: React.ReactNode;
}

export function ProductDetailHero({
  projection,
  specHighlights,
  mouseSpecifications,
  previewContents,
  accessories,
  details,
}: ProductDetailHeroProps): React.JSX.Element {
  const { product, brand, variants, primaryMedia, media } = projection;

  const [selectedVariant, setSelectedVariant] = useState(
    () =>
      variants.find((variant) => variant.id === projection.selectedVariantId) ??
      resolveCanonicalDefaultVariant(variants)
  );
  const mouseSpecs =
    mouseSpecifications?.variants[selectedVariant.id] ?? mouseSpecifications?.common;
  const analyticsConsent = useAnalyticsConsent();

  useEffect(() => {
    if (analyticsConsent !== "granted") return;
    trackItemView(
      analyticsItem(
        selectedVariant.sku,
        product.name,
        selectedVariant.title || selectedVariant.id,
        selectedVariant.priceCents,
        1
      )
    );
  }, [analyticsConsent, product.name, selectedVariant]);

  const selectVariant = useCallback((variant: ProductVariantDetail) => {
    setSelectedVariant(variant);
    window.history.replaceState(
      window.history.state,
      "",
      buildVariantHref(window.location.href, variant)
    );
  }, []);

  // The photo the gallery opens on for this variant, reused as the sticky bar's thumbnail.
  const thumbnailKey = useMemo(() => {
    const gallery = buildEligibleGallery(media, primaryMedia, selectedVariant.id);
    const index = resolveDefaultFocusedIndex(
      gallery,
      primaryMedia,
      selectedVariant.id,
      selectedVariant.thumbnailMediaAssetId
    );
    return index >= 0 ? (gallery[index]?.asset.objectKey ?? null) : null;
  }, [media, primaryMedia, selectedVariant.id, selectedVariant.thumbnailMediaAssetId]);

  return (
    <MotionConfig reducedMotion="user">
      <section
        className={styles.heroLayout}
        data-testid="product-detail-hero"
        aria-label="Información y compra del producto"
      >
        <div className={styles.galleryColumn}>
          <ProductMediaGallery
            media={media}
            primaryMedia={primaryMedia}
            selectedVariant={selectedVariant}
            productName={product.name}
            brandName={brand.name}
          />
        </div>

        <div className={styles.commerceColumn}>
          <ProductCommercePanel
            product={product}
            brand={brand}
            variants={variants}
            media={media}
            selectedVariant={selectedVariant}
            onSelectVariant={selectVariant}
            thumbnailKey={thumbnailKey}
            specHighlights={mouseSpecs?.highlights ?? specHighlights}
            mouseWeight={mouseSpecs?.weight}
            accessories={accessories}
            deliveryOptions={projection.deliveryOptions}
            details={
              mouseSpecs && mouseSpecifications ? (
                <PdpTechnicalDetails
                  config={{
                    ...mouseSpecifications.details,
                    specifications: mouseSpecs.legacyDetails,
                  }}
                  specRows={
                    product.pdpConfig?.highlightsEnabled === false
                      ? [...mouseSpecs.highlights, ...mouseSpecs.secondary]
                      : mouseSpecs.secondary
                  }
                  previewContents={previewContents}
                />
              ) : (
                details
              )
            }
          />
        </div>
      </section>
    </MotionConfig>
  );
}
