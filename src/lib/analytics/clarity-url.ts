import { VARIANT_URL_PARAM } from "../catalog/product-variant-selection";

const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const privateSlug = /^(?:(?:gp|pedido|order|token)[-_]|id-[0-9a-f]{8}-[0-9a-f]{4}-)|[0-9]{8,}/;
const technicalRange = /^(?:peso|dpi|polling)_(?:min|max)$/;
const sorts = new Set(["recientes", "precio-menor", "precio-mayor", "nombre-asc", "nombre-desc"]);
const slugFilters = new Set([
  "marca",
  "categoria",
  "forma",
  "sensor",
  "formato",
  "tipo_switch",
  "superficie",
  "tamano",
  "tipo_audio",
  "tipo_accesorio",
]);
const listing = /^\/(?:categorias|marcas)\/([a-z0-9-]+)$/;
const product = /^\/productos\/([a-z0-9-]+)$/;

function publicSlug(value: string) {
  return value.length <= 120 && slug.test(value) && !privateSlug.test(value);
}

export function isClarityPublicUrl(url: URL, origin: string) {
  if (url.origin !== origin || url.hash || url.search.length > 1500) return false;
  const path = url.pathname.replace(/\/$/, "") || "/";
  if (path === "/" || path === "/carrito") return !url.search;
  const [productPath, productSlug] = product.exec(path) ?? [];
  if (productPath) {
    if (!publicSlug(productSlug!)) return false;
    const params = [...url.searchParams];
    return (
      !params.length ||
      (params.length === 1 && params[0]?.[0] === VARIANT_URL_PARAM && publicSlug(params[0][1]))
    );
  }
  const [listingPath, listingSlug] = listing.exec(path) ?? [];
  if (path !== "/productos" && (!listingPath || !publicSlug(listingSlug!))) return false;
  return [...url.searchParams].every(([key, value]) => {
    if (key === "sort") return sorts.has(value);
    if (key === "page") return /^[1-9]\d{0,3}$/.test(value);
    if (key === "stock") return value === "1";
    if (key === "marca" || key === "categoria") return publicSlug(value);
    if (key === "precio_min" || key === "precio_max") return /^\d{1,6}(?:\.\d{1,2})?$/.test(value);
    if (!listingPath) return false;
    if (slugFilters.has(key)) return publicSlug(value);
    if (key === "hotswap") return value === "1";
    return technicalRange.test(key) && /^\d{1,6}(?:\.\d{1,3})?$/.test(value);
  });
}

export function isClaritySafeReferrer(raw: string, origin: string) {
  if (!raw) return true;
  try {
    const url = new URL(raw);
    if (url.origin === origin) return isClarityPublicUrl(url, origin);
    // Modern referrer policy normally supplies only an external origin.
    return (
      url.protocol === "https:" &&
      url.pathname === "/" &&
      !url.search &&
      !url.hash &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}
