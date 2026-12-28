import type { Metadata } from "next";
import { APP_CONFIG } from "@/config/app";
import { getCommercialProductTitle } from "@/content/seo/commercial-catalog";
import { resolvePublicMediaUrl } from "@/lib/media/resolve-public-media-url";
import type { ProductDetailEntity, ProductVariantDetail } from "./product-detail-types";
import { buildEligibleGallery, resolveDefaultFocusedIndex } from "./product-gallery-selection";
import { EMPTY_PRODUCT_PDP_CONFIG, projectPdpVariants } from "./product-pdp-config";
import {
  buildVariantHref,
  resolveProductDefaultVariant,
  variantUrlSlug,
} from "./product-variant-selection";

/**
 * Normalizes text for SEO metadata (subtitle / description).
 * Collapses whitespace and limits length to <= 160 characters without broken trailing spaces.
 */
export function normalizeSeoText(text: string, maxLength = 160): string {
  const collapsed = text.trim().replace(/\s+/g, " ");
  if (collapsed.length <= maxLength) {
    return collapsed;
  }
  const prefix = collapsed.slice(0, maxLength + 1);
  const wordBoundary = prefix.lastIndexOf(" ");
  return collapsed.slice(0, wordBoundary > 0 ? wordBoundary : maxLength).trimEnd();
}

export function resolveVisibleProductDescription(
  product: Pick<ProductDetailEntity, "description" | "subtitle">
): string | undefined {
  const description = product.description?.trim();
  if (description) {
    return description;
  }
  return product.subtitle?.trim();
}

/** Uses the public description first, then the subtitle shown in the commercial panel. */
export function resolveProductDescription(product: ProductDetailEntity): string {
  const description = resolveVisibleProductDescription(product);
  if (description) {
    return normalizeSeoText(description.split(/\r?\n\s*\r?\n/, 1)[0] ?? description);
  }
  const fallback = `Conoce ${product.name} de ${product.brand.name} en Gamer Perú. Revisa sus características, variantes y precio en soles.`;
  return normalizeSeoText(fallback);
}

export interface ResolvedSocialImage {
  url: string;
  alt: string;
  width?: number;
  height?: number;
}

/**
 * Resolves safe product-level social imagery adhering to Amendment B:
 * - Candidate 1: product.primaryMedia (ONLY if variantId === null, image MIME, safe URL)
 * - Candidate 2: first item in product.media where variantId === null, image MIME, safe URL
 * - Candidate 3: null (strictly rejects variant-specific images, videos, documents, brand logos)
 */
export function resolveProductSocialImage(
  product: ProductDetailEntity
): ResolvedSocialImage | null {
  const canonicalOrigin = `https://${APP_CONFIG.canonicalHost}`;

  const formatAbsoluteUrl = (resolvedUrl: string): string => {
    if (resolvedUrl.startsWith("/")) {
      return `${canonicalOrigin}${resolvedUrl}`;
    }
    return resolvedUrl;
  };

  // Candidate 1: Global primary media
  if (
    product.primaryMedia &&
    product.primaryMedia.variantId === null &&
    product.primaryMedia.asset.mimeType.startsWith("image/")
  ) {
    const safeUrl = resolvePublicMediaUrl(product.primaryMedia.asset.objectKey);
    if (safeUrl) {
      return {
        url: formatAbsoluteUrl(safeUrl),
        alt: product.primaryMedia.asset.altText ?? product.name,
        width: product.primaryMedia.asset.width ?? undefined,
        height: product.primaryMedia.asset.height ?? undefined,
      };
    }
  }

  // Candidate 2: First global image in product.media
  for (const item of product.media) {
    if (item.variantId === null && item.asset.mimeType.startsWith("image/")) {
      const safeUrl = resolvePublicMediaUrl(item.asset.objectKey);
      if (safeUrl) {
        return {
          url: formatAbsoluteUrl(safeUrl),
          alt: item.asset.altText ?? product.name,
          width: item.asset.width ?? undefined,
          height: item.asset.height ?? undefined,
        };
      }
    }
  }

  // Candidate 3: None
  return null;
}

/**
 * Builds Next.js Metadata for the Product Detail Page.
 */
export function buildProductMetadata(product: ProductDetailEntity): Metadata {
  const canonicalUrl = `https://${APP_CONFIG.canonicalHost}/productos/${product.slug}`;
  const commercialTitle = getCommercialProductTitle(product.slug);
  const title = commercialTitle
    ? `${commercialTitle} | Gamer Perú`
    : `${product.name} — ${product.brand.name} | Gamer Perú`;
  const description = resolveProductDescription(product);
  const socialImage = resolveProductSocialImage(product);

  return {
    title,
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      siteName: APP_CONFIG.name,
      locale: "es_PE",
      type: "website",
      images: socialImage
        ? [
            {
              url: socialImage.url,
              alt: socialImage.alt,
              width: socialImage.width,
              height: socialImage.height,
            },
          ]
        : undefined,
    },
    robots: {
      index: true,
      follow: true,
    },
  };
}

const variantDimensions = {
  color: ["color", "colorway"],
  size: ["size", "talla", "tamaño"],
  material: ["material"],
  pattern: ["pattern", "patrón"],
} as const;

const revisionAttributes = new Set([
  "version",
  "versión",
  "revision",
  "revisión",
  "model",
  "modelo",
]);

export function variantRevisionKey(variant: Pick<ProductVariantDetail, "attributes">): string {
  const values = Object.entries(variant.attributes)
    .filter(([key]) => revisionAttributes.has(key.trim().toLowerCase()))
    .map(([, value]) => String(value).trim().toLowerCase())
    .filter(Boolean);
  return JSON.stringify([...new Set(values)].sort());
}

export function getVariantDimensions(
  variant: Pick<ProductVariantDetail, "attributes">
): Record<string, string> {
  const attributes = Object.entries(variant.attributes);
  return Object.fromEntries(
    Object.entries(variantDimensions).flatMap(([property, aliases]) => {
      const value = attributes.find(([key]) =>
        (aliases as readonly string[]).includes(key.toLowerCase().trim())
      )?.[1];
      return typeof value === "string" && value.trim() ? [[property, value.trim()]] : [];
    })
  );
}

function structuredVariantImage(product: ProductDetailEntity, variant: ProductVariantDetail) {
  const ordered = buildEligibleGallery(product.media, product.primaryMedia, variant.id);
  const index = resolveDefaultFocusedIndex(
    ordered,
    product.primaryMedia,
    variant.id,
    variant.thumbnailMediaAssetId
  );
  const candidates = [
    ordered[index],
    ...ordered.filter((item) => item.variantId === variant.id),
    ...ordered,
  ];
  for (const item of candidates) {
    if (!item?.asset.mimeType.startsWith("image/")) continue;
    const url = resolvePublicMediaUrl(item.asset.objectKey);
    if (url) return new URL(url, `https://${APP_CONFIG.canonicalHost}`).href;
  }
  return undefined;
}

/** Emits only catalog-backed offers; the PDP reader supplies sellable stock and current pricing. */
export function buildProductStructuredData(
  product: ProductDetailEntity,
  rating?: { average: number | null; count: number },
  selection?: ProductVariantDetail,
  projectedVariants: ProductVariantDetail[] = projectPdpVariants(
    product.variants,
    product.pdpConfig ?? EMPTY_PRODUCT_PDP_CONFIG
  )
): Record<string, unknown> | null {
  const canonicalUrl = `https://${APP_CONFIG.canonicalHost}/productos/${product.slug}`;
  const description = resolveVisibleProductDescription(product);
  const variants = projectedVariants.filter(
    (variant) => variant.productId === product.id && variant.status === "ACTIVE"
  );
  if (!variants.length) return null;

  const selected =
    variants.find(({ id }) => id === selection?.id) ??
    resolveProductDefaultVariant(product.slug, variants);
  const aggregateRating =
    rating && rating.count > 0 && rating.average !== null
      ? {
          "@type": "AggregateRating",
          ratingValue: rating.average.toFixed(1),
          reviewCount: rating.count,
          bestRating: "5",
          worstRating: "1",
        }
      : undefined;
  const common = {
    ...(description ? { description } : {}),
    brand: { "@type": "Brand", name: product.brand.name },
    category: product.category.name,
  };

  const members = variants.map((variant) => ({
    variant,
    dimensions: getVariantDimensions(variant),
    slug: variantUrlSlug(variant),
    image: structuredVariantImage(product, variant),
  }));
  const axes = Object.keys(variantDimensions).filter(
    (axis) =>
      members.every(({ dimensions }) => Boolean(dimensions[axis])) &&
      new Set(members.map(({ dimensions }) => dimensions[axis]!.toLowerCase())).size > 1
  );
  const variationKeys = members.map(({ dimensions }) =>
    JSON.stringify(axes.map((axis) => dimensions[axis]!.toLowerCase()))
  );
  const canGroup =
    variants.length > 1 &&
    axes.length > 0 &&
    // An axis like color must not hide known differences between catalog revisions.
    new Set(variants.map(variantRevisionKey)).size === 1 &&
    new Set(variationKeys).size === variants.length &&
    new Set(members.map(({ slug }) => slug)).size === variants.length &&
    new Set(variants.map(({ sku }) => sku.trim().toLowerCase())).size === variants.length &&
    members.every(
      ({ slug, variant, image }) =>
        /^[a-z0-9][a-z0-9-]{0,149}$/.test(slug) && variant.sku.trim() && image
    );

  function productNode(member: (typeof members)[number], useVariantUrl: boolean) {
    const { variant, dimensions, image } = member;
    const url = useVariantUrl
      ? new URL(buildVariantHref(canonicalUrl, variant), canonicalUrl).href
      : canonicalUrl;
    return {
      "@type": "Product",
      "@id": `${canonicalUrl}#variant-${encodeURIComponent(variant.id)}`,
      ...common,
      name: variants.length > 1 ? `${product.name} — ${variant.title}` : product.name,
      url,
      ...(variant.sku.trim() ? { sku: variant.sku } : {}),
      ...(image ? { image } : {}),
      ...dimensions,
      offers: {
        "@type": "Offer",
        price: (variant.priceCents / 100).toFixed(2),
        priceCurrency: APP_CONFIG.defaultCurrency,
        url,
        ...(variant.inStock === undefined
          ? {}
          : {
              availability: variant.inStock
                ? "https://schema.org/InStock"
                : "https://schema.org/OutOfStock",
            }),
      },
    };
  }

  const selectedMember = members.find(({ variant }) => variant.id === selected.id)!;
  const groupId = `${canonicalUrl}#product-group`;
  const entity = canGroup
    ? {
        "@type": "ProductGroup",
        "@id": groupId,
        ...common,
        name: product.name,
        url: canonicalUrl,
        productGroupID: product.id,
        variesBy: axes.map((axis) => `https://schema.org/${axis}`),
        hasVariant: members.map((member) => ({
          ...productNode(member, true),
          isVariantOf: { "@id": groupId },
        })),
      }
    : productNode(
        selectedMember,
        variants.length > 1 &&
          /^[a-z0-9][a-z0-9-]{0,149}$/.test(selectedMember.slug) &&
          members.filter(({ slug }) => slug === selectedMember.slug).length === 1
      );

  // 3. BreadcrumbList Node
  const breadcrumbNode: Record<string, unknown> = {
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Inicio",
        item: `https://${APP_CONFIG.canonicalHost}/`,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: product.category.name,
        item: `https://${APP_CONFIG.canonicalHost}/categorias/${product.category.slug}`,
      },
      {
        "@type": "ListItem",
        position: 3,
        name: product.name,
        item: canonicalUrl,
      },
    ],
  };

  // 4. Optional FAQPage Node (semantic Schema.org data only when visible FAQ exists)
  let faqNode: Record<string, unknown> | null = null;
  if (product.story?.blocks && product.story.blocks.length > 0) {
    const faqItems: Array<{ question: string; answer: string }> = [];
    for (const block of product.story.blocks) {
      if (block.type === "faq" && Array.isArray(block.payload.items)) {
        for (const item of block.payload.items) {
          faqItems.push({
            question: item.question,
            answer: item.answer,
          });
        }
      }
    }

    if (faqItems.length > 0) {
      faqNode = {
        "@type": "FAQPage",
        mainEntity: faqItems.map((item) => ({
          "@type": "Question",
          name: item.question,
          acceptedAnswer: {
            "@type": "Answer",
            text: item.answer,
          },
        })),
      };
    }
  }

  const graphNodes = [
    { ...entity, ...(aggregateRating ? { aggregateRating } : {}) },
    breadcrumbNode,
    ...(faqNode ? [faqNode] : []),
  ];

  return {
    "@context": "https://schema.org",
    "@graph": graphNodes,
  };
}

/**
 * Secure JSON-LD serializer.
 * Escapes HTML characters to prevent script injection when rendered inside <script type="application/ld+json">.
 */
export function serializeJsonLd(data: unknown): string {
  const json = JSON.stringify(data);
  return json
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
