import type { CartLineSnapshot } from "@/lib/cart/types";
import type { CheckoutCartItemDTO } from "@/lib/checkout/types";

const exactPages: Record<string, string> = {
  "/": "Inicio",
  "/productos": "Catálogo",
  "/productos/filtros": "Catálogo",
  "/buscar": "Búsqueda",
  "/carrito": "Carrito",
  "/checkout": "Checkout",
  "/soporte": "Soporte",
  "/soporte/contacto": "Contacto",
  "/soporte/preguntas-frecuentes": "Preguntas frecuentes",
  "/soporte/distribuidores": "Distribuidores",
  "/soporte/tienda-oficial": "Tienda oficial",
  "/software": "Software",
  "/legal/cookies": "Política de cookies",
  "/legal/privacidad": "Política de privacidad",
  "/legal/terminos": "Términos de servicio",
  "/legal/devoluciones": "Cambios y devoluciones",
};
const pageGroups = [
  {
    pattern: /^\/productos\/[a-z0-9-]+(?:\/variante\/[a-z0-9-]+)?$/i,
    path: "/productos",
    title: "Ficha de producto",
  },
  { pattern: /^\/categorias\/[a-z0-9-]+(?:\/filtros)?$/i, path: "/productos", title: "Categoría" },
  { pattern: /^\/marcas\/[a-z0-9-]+(?:\/filtros)?$/i, path: "/productos", title: "Marca" },
  { pattern: /^\/guia-de-compra\/[a-z0-9-]+$/i, path: "/", title: "Guía de compra" },
  { pattern: /^\/software\/[a-z0-9-]+$/i, path: "/software", title: "Software" },
];

export function analyticsPage(pathname: string) {
  const path = pathname.replace(/\/$/, "") || "/";
  const exact = Object.hasOwn(exactPages, path) ? exactPages[path] : undefined;
  if (exact) return { path: path === "/productos/filtros" ? "/productos" : path, title: exact };
  // Keep navigations distinct locally without sending unverified route parameters.
  const group = pageGroups.find(({ pattern }) => pattern.test(path));
  return group ? { path: group.path, title: group.title } : null;
}

const referralOrigins = new Set([
  "https://www.google.com",
  "https://www.google.com.pe",
  "https://www.bing.com",
  "https://duckduckgo.com",
  "https://www.facebook.com",
  "https://l.facebook.com",
  "https://www.instagram.com",
  "https://l.instagram.com",
  "https://www.tiktok.com",
  "https://www.youtube.com",
]);

export function analyticsReferrer(raw: string, origin: string): string {
  if (!raw) return "";
  try {
    const url = new URL(raw);
    if (url.origin === origin) {
      const page = analyticsPage(url.pathname);
      return page ? origin + page.path : "";
    }
    return referralOrigins.has(url.origin) ? url.origin + "/" : "";
  } catch {
    return "";
  }
}

export interface AnalyticsItem {
  item_id: string;
  item_name: string;
  item_variant: string;
  price: number;
  quantity: number;
}

function catalogText(value: string) {
  const clean = value.replace(/\s+/g, " ").trim();
  return clean && !/[@]|https?:\/\/|\b(?:wa\.me|www\.)|(?:^|\s)\+\d[\d\s()-]{7,}\d\b/i.test(clean)
    ? clean.slice(0, 100)
    : "";
}

export function analyticsItem(
  sku: string,
  productName: string,
  variant: string,
  priceCents: number,
  quantity: number
): AnalyticsItem | null {
  const item_id = catalogText(sku);
  const item_name = catalogText(productName);
  const item_variant = catalogText(variant);
  if (
    !item_id ||
    !item_name ||
    !item_variant ||
    !Number.isSafeInteger(priceCents) ||
    priceCents < 0 ||
    !Number.isSafeInteger(quantity) ||
    quantity < 1
  )
    return null;
  return { item_id, item_name, item_variant, price: priceCents / 100, quantity };
}

function variantName(id: string, attributes: unknown): string {
  if (!attributes || typeof attributes !== "object") return id;
  const supported = /^(color|colorway|size|talla|tamaño|switch|version|versión)$/i;
  const parts = Object.entries(attributes)
    .filter(
      ([key, value]) => supported.test(key) && typeof value === "string" && catalogText(value)
    )
    .map(([, value]) => value);
  return parts.length ? parts.join(" / ") : id;
}

export function analyticsCartItem(line: CartLineSnapshot, quantity: number) {
  return analyticsItem(
    line.sku,
    line.productName,
    variantName(line.variantId, line.selectedAttributes),
    line.unitPriceCents,
    quantity
  );
}

export function analyticsCheckoutItem(item: CheckoutCartItemDTO) {
  return analyticsItem(
    item.sku,
    item.productName,
    variantName(item.variantId, item.attributes),
    item.priceCents,
    item.quantity
  );
}
