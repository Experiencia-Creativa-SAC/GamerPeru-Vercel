import "server-only";
import { createHash } from "node:crypto";
import { APP_CONFIG } from "@/config/app";
import { resolvePublicMediaUrl } from "@/lib/media/resolve-public-media-url";
import {
  getVariantDimensions,
  resolveVisibleProductDescription,
  variantRevisionKey,
} from "@/lib/catalog/pdp-seo";
import {
  buildEligibleGallery,
  resolveDefaultFocusedIndex,
} from "@/lib/catalog/product-gallery-selection";
import { productPdpConfigSchema, projectPdpVariants } from "@/lib/catalog/product-pdp-config";
import { buildVariantHref, variantUrlSlug } from "@/lib/catalog/product-variant-selection";

export type MerchantMedia = {
  mediaAssetId: string;
  variantId: string | null;
  displayOrder: number;
  asset: {
    objectKey: string;
    mimeType: string;
    width: number | null;
    height: number | null;
  };
};

export type MerchantVariant = {
  id: string;
  sku: string;
  title: string;
  priceCents: number;
  attributes: Record<string, string>;
  availableUnits: number;
  condition: "new" | "refurbished" | "used" | null;
  verifiedGtin: string | null;
  verifiedMpn: string | null;
};

export type MerchantProduct = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  subtitle: string | null;
  brand: string;
  category: string;
  presentation: unknown;
  variants: MerchantVariant[];
  primaryMedia: MerchantMedia | null;
  media: MerchantMedia[];
};

const origin = `https://${APP_CONFIG.canonicalHost}`;
const largeImageRequirementAt = Date.UTC(2027, 0, 31);
const imageExtensions: Readonly<Record<string, RegExp>> = {
  "image/jpeg": /\.jpe?g$/i,
  "image/png": /\.png$/i,
  "image/webp": /\.webp$/i,
  "image/gif": /\.gif$/i,
  "image/bmp": /\.bmp$/i,
  "image/tiff": /\.tiff?$/i,
};

function text(value: unknown, max: number) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max).trimEnd() : "";
}

function node(name: string, value: string) {
  const escaped = value
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uD800-\uDFFF\uFFFE\uFFFF]/gu, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
  return `<${name}>${escaped}</${name}>`;
}

function validGtin(value: string | null): string | undefined {
  if (!value || !/^(?:\d{8}|\d{12,14})$/.test(value) || /^0+$/.test(value)) return;
  let sum = 0;
  for (let index = value.length - 1; index >= 0; index--) {
    sum += Number(value[index]) * ((value.length - index) % 2 === 0 ? 3 : 1);
  }
  return sum % 10 === 0 ? value : undefined;
}

function imageLinks(
  product: MerchantProduct,
  variantId: string,
  thumbnailId: string | null,
  minSize: number
) {
  const gallery = buildEligibleGallery(product.media, product.primaryMedia, variantId);
  const focused = resolveDefaultFocusedIndex(gallery, product.primaryMedia, variantId, thumbnailId);
  const images = new Set<string>();
  for (const item of [
    gallery[focused],
    ...gallery.filter((item) => item.variantId === variantId),
    ...gallery,
  ]) {
    if (!item) continue;
    const { objectKey, width, height, mimeType } = item.asset;
    if (
      !imageExtensions[mimeType.toLowerCase()]?.test(objectKey) ||
      (width !== null && width < minSize) ||
      (height !== null && height < minSize)
    ) {
      continue;
    }
    const resolved = resolvePublicMediaUrl(objectKey);
    if (!resolved) continue;
    const url = new URL(resolved, origin);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) continue;
    if (url.href.length <= 2000) images.add(url.href);
    if (images.size === 11) break;
  }
  return [...images];
}

type Offer = {
  variant: MerchantVariant;
  href: string;
  images: [string, ...string[]];
  options: Record<string, string>;
};

function renderOffer({
  offer,
  group,
  name,
  brand,
  description,
  hasVariants,
}: {
  offer: Offer;
  group: { id: string; title: string; options: string[] } | null;
  name: string;
  brand: string;
  description: string;
  hasVariants: boolean;
}) {
  const { variant, href, images, options } = offer;
  const sku = text(variant.sku, 50);
  const variantTitle = text(variant.title, 150);
  const title =
    hasVariants && variantTitle
      ? [text(name, Math.max(0, 147 - variantTitle.length)), variantTitle]
          .filter(Boolean)
          .join(" — ")
      : text(name, 150);
  const gtin = validGtin(variant.verifiedGtin);
  const mpn = text(variant.verifiedMpn, 70);

  return [
    "<item>",
    node("g:title", title),
    node("g:description", description),
    node("g:link", href),
    node("g:id", variant.id),
    node("g:brand", brand),
    `<g:product_detail>${node("g:attribute_name", "SKU")}${node("g:attribute_value", sku)}</g:product_detail>`,
    node("g:image_link", images[0]),
    ...images.slice(1).map((image) => node("g:additional_image_link", image)),
    node("g:price", `${(variant.priceCents / 100).toFixed(2)} ${APP_CONFIG.defaultCurrency}`),
    node("g:availability", variant.availableUnits > 0 ? "in_stock" : "out_of_stock"),
    node("g:condition", variant.condition ?? "new"),
    ...(gtin ? [node("g:gtin", gtin)] : []),
    ...(mpn ? [node("g:mpn", mpn)] : []),
    ...["color", "size", "material", "pattern"].flatMap((key) =>
      options[key] ? [node(`g:${key}`, options[key])] : []
    ),
    ...(group
      ? [
          node("g:item_group_id", group.id),
          node("g:item_group_title", group.title),
          ...group.options.flatMap((key) => {
            const value = options[key];
            return value
              ? [
                  `<g:variant_option>${node("g:name", key === "switch" ? "Interruptor" : key)}${node("g:value", value)}</g:variant_option>`,
                ]
              : [];
          }),
        ]
      : []),
    "</item>",
  ].join("");
}

function offerGroups(product: MerchantProduct, minSize: number) {
  const presentation = productPdpConfigSchema.shape.variants.safeParse(
    product.presentation ?? undefined
  );
  const variants = projectPdpVariants(product.variants, {
    variants: presentation.success ? presentation.data : {},
  });
  const base = origin + "/productos/" + product.slug;
  const groups = new Map<string, Offer[]>();
  const seenLinks = new Set<string>();
  for (const variant of variants) {
    const slug = variantUrlSlug(variant);
    if (!/^[a-z0-9][a-z0-9-]{0,149}$/.test(slug) || seenLinks.has(slug)) continue;
    // Like the storefront selector, only the first variant matching a shared slug is reachable.
    seenLinks.add(slug);
    if (
      !text(variant.sku, 50) ||
      !Number.isSafeInteger(variant.priceCents) ||
      variant.priceCents <= 0
    )
      continue;
    const [image, ...additional] = imageLinks(
      product,
      variant.id,
      variant.thumbnailMediaAssetId,
      minSize
    );
    if (!image) continue;

    const options = Object.fromEntries(
      Object.entries({
        ...getVariantDimensions(variant),
        switch: variant.attributes.switch,
        Variante: variant.title,
      })
        .map(([key, value]) => [key, text(value, 100)])
        .filter(([, value]) => value)
    );
    const key = variantRevisionKey(variant);
    const offer: Offer = {
      variant,
      href: origin + buildVariantHref(base, variant),
      images: [image, ...additional],
      options,
    };
    const group = groups.get(key);
    if (group) group.push(offer);
    else groups.set(key, [offer]);
  }
  return groups;
}

/** Serializes a complete snapshot. Skipped variants cannot be sold through a valid Google listing. */
export function buildGoogleMerchantRss(products: readonly MerchantProduct[], now = Date.now()) {
  const minSize = now >= largeImageRequirementAt ? 500 : 100;
  const items: string[] = [];
  const ids = new Set<string>();
  let activeVariants = 0;
  let includedProducts = 0;
  for (const product of products) {
    activeVariants += product.variants.length;
    const name = text(product.name, 200);
    const brand = text(product.brand, 70);
    if (!name || !brand) continue;
    const description = text(
      resolveVisibleProductDescription(product) ??
        `${name}. Marca: ${brand}. Categoría: ${product.category}.`,
      5000
    );
    const groups = offerGroups(product, minSize);
    if (groups.size) includedProducts++;
    for (const [revision, offers] of groups) {
      const first = offers[0];
      if (!first) continue;
      const options = Object.keys(first.options).filter(
        (key) => key !== "Variante" && offers.every((offer) => offer.options[key])
      );
      const signatures = offers.map((offer) =>
        JSON.stringify(options.map((key) => offer.options[key]))
      );
      if (new Set(signatures).size !== offers.length) options.push("Variante");
      const group =
        offers.length > 1
          ? {
              id:
                revision === "[]"
                  ? product.id
                  : `${product.id}-${createHash("sha256").update(revision).digest("hex").slice(0, 12)}`,
              title: text(name, 150),
              options,
            }
          : null;
      for (const offer of offers) {
        if (ids.has(offer.variant.id))
          throw new Error("El feed contiene identificadores repetidos.");
        ids.add(offer.variant.id);
        items.push(
          renderOffer({
            offer,
            group,
            name,
            brand,
            description,
            hasVariants: product.variants.length > 1,
          })
        );
      }
    }
  }

  if (!items.length) throw new Error("No hay ofertas aptas para generar el feed.");
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel>',
    node("title", "GamerPerú"),
    node("link", origin + "/"),
    node("description", "Catálogo de GamerPerú para Perú."),
    node("language", "es-pe"),
    ...items,
    "</channel></rss>",
  ].join("\n");
  return {
    xml,
    etag: '"' + createHash("sha256").update(xml).digest("base64url") + '"',
    coverage: { activeVariants, includedProducts, items: items.length },
  };
}
