import type { DeliveryPresentationOption } from "@/lib/checkout/delivery-presentation";
import type { ProductCommerceConfig } from "@/lib/catalog/product-pdp-config";
import type { ProductMediaItem, ProductVariantDetail } from "@/lib/catalog/product-detail-types";

/**
 * Narrow Client Component Projection for Commerce Hero.
 *
 * Invariant:
 * Strictly excludes Product Story, Story Blocks, and ProductSpecifications.
 * Only encapsulates public fields necessary for interactive variant selection,
 * media gallery focus, and price/SKU presentation.
 */
export interface CommerceHeroProjection {
  product: {
    id: string;
    name: string;
    slug?: string;
    subtitle: string | null;
    pdpConfig?: ProductCommerceConfig;
  };
  brand: {
    name: string;
    slug: string;
  };
  deliveryOptions?: DeliveryPresentationOption[];
  variants: ProductVariantDetail[];
  selectedVariantId?: string;
  primaryMedia: ProductMediaItem | null;
  media: ProductMediaItem[];
}
