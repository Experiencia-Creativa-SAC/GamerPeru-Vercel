"use client";

import type { ProductCommerceConfig } from "@/lib/catalog/product-pdp-config";

import React, { useRef, useState } from "react";
import Link from "@/components/app-link";
import { AlertCircle, Award, BookOpen, Gift, ShieldCheck, Tag, Truck, Zap } from "lucide-react";
import { useCart } from "@/components/cart";
import { DomeButton, DomeLink, Icon } from "@/components/ui";
import { WishlistButton } from "@/components/wishlist";
import { STOCK_INQUIRY_WHATSAPP } from "@/config/features";
import { publicEnv } from "@/config/public-env";
import { RETURNS_PATH } from "@/content/legal/returns";
import type {
  DeliveryPresentationOption,
  PublicDeliveryMode,
} from "@/lib/checkout/delivery-presentation";
import { productWhatsAppHref } from "@/lib/support/whatsapp";
import { MAX_CART_LINE_QUANTITY } from "@/lib/cart/constants";
import type { ProductVariantDetail } from "@/lib/catalog/product-detail-types";
import { formatCurrency } from "@/lib/utils/currency";
import type { FormattedSpecRow } from "./hardware-specifications";
import { PdpAccessories, type PdpAccessory } from "./pdp-accessories";
import { PdpDeliveryOptions } from "./pdp-delivery-options";
import { PdpQuantityStepper } from "./pdp-quantity-stepper";
import { PdpSpecGrid } from "./pdp-spec-grid";
import { VariantSelector } from "./variant-selector";
import type { ProductMediaItem } from "@/lib/catalog/product-detail-types";
import { StickyBuyBar } from "./sticky-buy-bar";
import { WhatsAppIcon } from "./whatsapp-icon";
import styles from "./product-commerce-panel.module.css";

export interface ProductCommercePanelProps {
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
  variants: ProductVariantDetail[];
  media?: ProductMediaItem[];
  selectedVariant: ProductVariantDetail;
  onSelectVariant: (variant: ProductVariantDetail) => void;
  /** Object key of the photo shown for the selected variant, for the sticky buy bar. */
  thumbnailKey?: string | null;
  /** Formatted spec rows for the highlights grid (already display-ready). */
  specHighlights?: FormattedSpecRow[];
  mouseWeight?: string | null;
  /** Optional add-on list; omitted when the catalog has no accessories to offer. */
  accessories?: PdpAccessory[];
  /** Server-rendered detail sections (accordions) placed under the actions. */
  details?: React.ReactNode;
  deliveryOptions?: DeliveryPresentationOption[];
}

/** Prefilled question for a sold-out variant, sent to whoever handles restocks. */
function buildStockInquiryHref(productName: string, variantTitle: string): string {
  const message = `Hola, vi que ${productName} (${variantTitle}) está agotado en la web. ¿Cuándo vuelve a haber stock?`;
  return `https://wa.me/${STOCK_INQUIRY_WHATSAPP}?text=${encodeURIComponent(message)}`;
}

export function ProductCommercePanel({
  product,
  brand,
  variants,
  media = [],
  selectedVariant,
  onSelectVariant,
  thumbnailKey = null,
  specHighlights = [],
  mouseWeight,
  accessories,
  details,
  deliveryOptions = [],
}: ProductCommercePanelProps): React.JSX.Element {
  const { status, isMutating, pendingVariantIds, addItem, openDrawer, lastError } = useCart();
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const [hasAttemptedAdd, setHasAttemptedAdd] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [selectedAccessoryIds, setSelectedAccessoryIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const [selectedDelivery, setSelectedDelivery] = useState<PublicDeliveryMode | null>(null);
  const delivery =
    deliveryOptions.find(({ mode }) => mode === selectedDelivery) ??
    deliveryOptions.find(({ recommended }) => recommended) ??
    deliveryOptions[0];
  const pdpConfig = product.pdpConfig;
  const displayedWeight =
    mouseWeight === undefined && selectedVariant.weightGrams !== null
      ? `${selectedVariant.weightGrams} g`
      : mouseWeight;

  const isPending = isMutating || pendingVariantIds.has(selectedVariant.id);
  const isSoldOut = selectedVariant.inStock === false;
  const isAvailable = selectedVariant.status === "ACTIVE" && !isSoldOut;
  // The server renders this button before the cart provider can handle a click.
  const isAddDisabled = status === "UNINITIALIZED" || !isAvailable || isPending;
  const stockUnits = selectedVariant.availableUnits;
  const maxQuantity =
    stockUnits === undefined
      ? MAX_CART_LINE_QUANTITY
      : Math.max(1, Math.min(MAX_CART_LINE_QUANTITY, stockUnits));
  // Switching to a variant with less stock keeps the chosen quantity within reach.
  const effectiveQuantity = Math.min(quantity, maxQuantity);
  const isProfileRequired = status === "PROFILE_REQUIRED";

  const handleSelectVariant = (variant: ProductVariantDetail) => {
    setHasAttemptedAdd(false);
    onSelectVariant(variant);
  };

  const handleAddToCart = async (returnFocusTo: HTMLElement | null = addButtonRef.current) => {
    setHasAttemptedAdd(true);
    const success = await addItem(
      selectedVariant.id,
      effectiveQuantity,
      accessories?.filter((item) => selectedAccessoryIds.has(item.id)).map((item) => item.id)
    );
    if (success) {
      openDrawer({ returnFocusTo });
    }
  };

  const addLabel = isSoldOut
    ? "Agotado"
    : !isAvailable
      ? "No disponible"
      : isPending
        ? "Añadiendo..."
        : "Añadir al carrito";

  const showCompareAt =
    selectedVariant.compareAtPriceCents !== null &&
    selectedVariant.compareAtPriceCents > selectedVariant.priceCents;

  const discountPercent = showCompareAt
    ? Math.round(
        ((selectedVariant.compareAtPriceCents! - selectedVariant.priceCents) /
          selectedVariant.compareAtPriceCents!) *
          100
      )
    : null;

  const showPdpError = hasAttemptedAdd && Boolean(lastError) && !isPending && !isProfileRequired;
  const color = Object.entries(selectedVariant.attributes).find(
    ([key]) => key.toLowerCase() === "color"
  )?.[1];
  const productUrl = product.slug
    ? new URL(`/productos/${encodeURIComponent(product.slug)}`, publicEnv.NEXT_PUBLIC_SITE_URL).href
    : null;
  const whatsappHref = productWhatsAppHref({
    name: product.name,
    variant: selectedVariant.title,
    color,
    quantity: effectiveQuantity,
    unitPriceCents: selectedVariant.priceCents,
    deliveryName: delivery?.name,
    productUrl,
  });

  return (
    <div
      className={styles.panelContainer}
      data-testid="product-commerce-panel"
      data-cart-status={status}
    >
      <div className={styles.titleBlock}>
        <Link href={`/marcas/${brand.slug}`} className={styles.brandLink}>
          <span data-clarity-unmask="true">{brand.name}</span>
        </Link>
        <h1 className={styles.title} data-clarity-unmask="true">
          {product.name}
        </h1>
        {product.subtitle && <p className={styles.subtitle}>{product.subtitle}</p>}

        {pdpConfig?.rating.enabled &&
          pdpConfig.rating.average !== null &&
          pdpConfig.rating.count !== null &&
          pdpConfig.rating.count > 0 && (
            <div
              className={styles.rating}
              aria-label={`Calificación ${pdpConfig.rating.average} de 5, ${pdpConfig.rating.count} reseñas`}
            >
              <span aria-hidden="true">
                {"★".repeat(Math.round(pdpConfig.rating.average))}
                {"☆".repeat(5 - Math.round(pdpConfig.rating.average))}
              </span>
              <strong>{pdpConfig.rating.average.toFixed(1)}</strong>
              <a href="#opiniones" className={styles.ratingLink}>
                ({pdpConfig.rating.count} {pdpConfig.rating.count === 1 ? "opinión" : "opiniones"})
              </a>
            </div>
          )}

        <div className={styles.priceCluster} data-testid="price-cluster">
          <span
            className={styles.sellingPrice}
            data-testid="selling-price"
            data-clarity-unmask="true"
          >
            {formatCurrency(selectedVariant.priceCents)}
          </span>

          {showCompareAt && (
            <span
              className={styles.compareAtPrice}
              data-testid="compare-at-price"
              data-clarity-unmask="true"
            >
              {formatCurrency(selectedVariant.compareAtPriceCents!)}
            </span>
          )}

          {discountPercent !== null && discountPercent > 0 && (
            <span className={styles.discountBadge} data-testid="discount-badge">
              -{discountPercent}%
            </span>
          )}
        </div>

        <div className={styles.metaRow}>
          <span className={styles.skuTag} data-testid="variant-sku">
            SKU: {selectedVariant.sku}
          </span>
          {displayedWeight && (
            <span
              className={styles.weightTag}
              data-testid="variant-weight"
              data-clarity-unmask="true"
            >
              Peso: {displayedWeight}
            </span>
          )}
        </div>
      </div>

      {pdpConfig?.highlightsEnabled !== false && (
        <PdpSpecGrid rows={specHighlights} mouse={mouseWeight !== undefined} />
      )}

      {pdpConfig?.gift.enabled && pdpConfig.gift.title && (
        <section className={styles.giftBox}>
          <span className={styles.giftLabel}>{pdpConfig.gift.label}</span>
          <div className={styles.giftContent}>
            <Gift size={18} aria-hidden="true" />
            <div>
              <strong>{pdpConfig.gift.title}</strong>
              <p>{pdpConfig.gift.description}</p>
            </div>
          </div>
        </section>
      )}

      <VariantSelector
        variants={variants}
        media={media}
        selectedVariant={selectedVariant}
        onSelectVariant={handleSelectVariant}
      />

      {accessories && accessories.length > 0 && (
        <PdpAccessories
          accessories={accessories}
          selected={selectedAccessoryIds}
          onToggle={(id) =>
            setSelectedAccessoryIds((previous) => {
              const next = new Set(previous);
              if (next.has(id)) next.delete(id);
              else next.add(id);
              return next;
            })
          }
          disabled={isPending || isProfileRequired}
        />
      )}

      <div className={styles.actions}>
        {isProfileRequired ? (
          <div className={styles.profileRequiredBox} data-testid="pdp-profile-required-box">
            <div className={styles.profileRequiredMessage}>
              <Icon icon={AlertCircle} size="sm" aria-hidden="true" />
              <span>Debes completar tu perfil para utilizar el carrito de compras.</span>
            </div>
            <Link
              href="/auth/completar-perfil"
              className={styles.profileRequiredLink}
              data-testid="pdp-complete-profile-link"
            >
              Completar perfil
            </Link>
          </div>
        ) : (
          <>
            {isAvailable && stockUnits !== undefined && (
              <p className={styles.stockLine} data-testid="pdp-stock-units">
                <span className={styles.stockDot} aria-hidden="true" />
                {stockUnits === 1
                  ? "Queda 1 unidad en stock"
                  : `Quedan ${stockUnits} unidades en stock`}
              </p>
            )}
            <div className={styles.purchaseRow}>
              <PdpQuantityStepper
                value={effectiveQuantity}
                max={maxQuantity}
                onChange={setQuantity}
                disabled={!isAvailable || isPending}
              />
              <DomeButton
                ref={addButtonRef}
                tone="dark"
                className={styles.primaryAction}
                onClick={() => void handleAddToCart()}
                disabled={isAddDisabled}
                data-testid="pdp-add-to-cart-button"
              >
                <span data-clarity-unmask="true">{addLabel}</span>
              </DomeButton>
              <WishlistButton productId={product.id} productName={product.name} variant="inline" />
            </div>
          </>
        )}

        {isSoldOut ? (
          <DomeLink
            href={buildStockInquiryHref(product.name, selectedVariant.title)}
            tone="dark"
            className={styles.secondaryAction}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="pdp-stock-inquiry-button"
            data-analytics-whatsapp="product"
          >
            <WhatsAppIcon size={18} />
            <span data-clarity-unmask="true">Consultar</span>
          </DomeLink>
        ) : (
          whatsappHref && (
            <DomeLink
              href={whatsappHref}
              tone="light"
              className={styles.secondaryAction}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="pdp-whatsapp-button"
              data-analytics-whatsapp="product"
            >
              <WhatsAppIcon size={18} />
              <span data-clarity-unmask="true">Comprar por WhatsApp</span>
            </DomeLink>
          )
        )}

        {showPdpError && (
          <div role="alert" className={styles.errorBox} data-testid="pdp-add-to-cart-error">
            <Icon icon={AlertCircle} size="sm" aria-hidden="true" />
            <span>{lastError}</span>
          </div>
        )}
      </div>

      {delivery && (
        <PdpDeliveryOptions
          options={deliveryOptions}
          selected={delivery.mode}
          onSelect={setSelectedDelivery}
        />
      )}

      {details}

      {/* Only claims the store can stand behind: no stock or warranty promises. */}
      <ul className={styles.assuranceBox} data-testid="payment-trust-box">
        {pdpConfig?.support.warranty && (
          <li className={styles.assuranceItem}>
            <Award size={18} aria-hidden="true" />
            <span>{pdpConfig.support.warranty}</span>
          </li>
        )}
        {pdpConfig?.support.manualUrl && (
          <li className={styles.assuranceItem}>
            <BookOpen size={18} aria-hidden="true" />
            <a href={pdpConfig.support.manualUrl} target="_blank" rel="noopener noreferrer">
              Manual de usuario
            </a>
          </li>
        )}
        {pdpConfig?.support.driverUrl && (
          <li className={styles.assuranceItem}>
            <Zap size={18} aria-hidden="true" />
            <a href={pdpConfig.support.driverUrl} target="_blank" rel="noopener noreferrer">
              Web-hub / Software Driver
            </a>
          </li>
        )}
        <li className={styles.assuranceItem}>
          <Icon icon={ShieldCheck} size="md" aria-hidden="true" />
          <span>
            Paga en soles con <strong>Yape</strong>, <strong>Plin</strong> o transferencia. Consulta
            en el checkout las opciones según la entrega.
          </span>
        </li>
        {pdpConfig?.support.shippingNote && (
          <li className={styles.assuranceItem}>
            <Truck size={18} aria-hidden="true" />
            <span>{pdpConfig.support.shippingNote}</span>
          </li>
        )}
        <li className={styles.assuranceItem}>
          <Icon icon={Tag} size="md" aria-hidden="true" />
          <span>
            Precios finales en soles (PEN). <Link href={RETURNS_PATH}>Cambios y devoluciones</Link>
          </span>
        </li>
      </ul>

      {!isProfileRequired && (
        <StickyBuyBar
          anchorRef={addButtonRef}
          productName={product.name}
          variantTitle={selectedVariant.title}
          thumbnailKey={thumbnailKey}
          priceCents={selectedVariant.priceCents}
          label={addLabel}
          disabled={isAddDisabled}
          onAdd={(button) => void handleAddToCart(button)}
        />
      )}
    </div>
  );
}
