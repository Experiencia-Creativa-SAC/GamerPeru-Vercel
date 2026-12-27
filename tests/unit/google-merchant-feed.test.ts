import { DomUtils, parseDocument } from "htmlparser2";
import { describe, expect, it, vi } from "vitest";
import {
  buildGoogleMerchantRss,
  type MerchantMedia,
  type MerchantProduct,
  type MerchantVariant,
} from "@/lib/merchant/google-rss";
import { readGoogleMerchantCatalog } from "@/lib/merchant/google-catalog";
import { GET } from "@/app/feeds/google-merchant.xml/route";

vi.mock("@/lib/merchant/google-catalog", () => ({
  readGoogleMerchantCatalog: vi.fn(),
}));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn() } }));

const day = Date.UTC(2026, 11, 27);
const origin = "https://gamerperu.com";
const blackId = "e36409a2-84e6-4240-91a2-780b97afbd42";
const whiteId = "c554a8ba-effc-437b-bd13-3bb907c25ce2";
const variant = (values: Partial<MerchantVariant>): MerchantVariant => ({
  id: blackId,
  sku: "SKU-NEGRO",
  title: "Negro",
  priceCents: 10990,
  attributes: { color: "Negro", revision: "V2" },
  availableUnits: 2,
  condition: null,
  verifiedGtin: null,
  verifiedMpn: null,
  ...values,
});
const media = (filename: string, variantId: string | null = null): MerchantMedia => ({
  mediaAssetId: filename,
  variantId,
  displayOrder: 0,
  asset: {
    objectKey: "products/test/" + filename,
    mimeType: "image/webp",
    width: 800,
    height: 650,
  },
});
const product = (values: Partial<MerchantProduct> = {}): MerchantProduct => ({
  id: "8dfa73c3-304c-4492-96e7-ecab7666aa2f",
  slug: "mouse-prueba",
  name: "Ratón & edición 🖱️",
  description: "  Precisión < 1 mm & colores.\nDos modos.",
  subtitle: "Otro texto",
  brand: "A & B",
  category: "Mouses",
  presentation: {},
  variants: [
    variant({ verifiedGtin: "4006381333931", verifiedMpn: "MODEL-01" }),
    variant({
      id: whiteId,
      sku: "SKU-BLANCO",
      title: "Blanco",
      attributes: { color: "Blanco", revision: "V2" },
      availableUnits: 0,
      priceCents: 11900,
      condition: "used",
      verifiedGtin: "4006381333932",
    }),
  ],
  media: [media("general.webp"), media("negro.webp", blackId), media("blanco.webp", whiteId)],
  primaryMedia: null,
  ...values,
});

describe("RSS de Google Merchant", () => {
  it("publica precios, stock y enlaces por variante con los atributos e imágenes correctos", () => {
    const result = buildGoogleMerchantRss([product()], day);
    const document = parseDocument(result.xml, { xmlMode: true });
    const query = (item: typeof document.children, tag: string) =>
      DomUtils.getElementsByTagName(tag, item, true);
    const read = (item: typeof document.children, tag: string) =>
      query(item, tag).map((element) => DomUtils.textContent(element));
    const [black, white] = query(document.children, "item").map((item) => item.children);
    if (!black || !white) throw new Error("Faltan variantes en el RSS");
    expect(read(document.children, "language")).toEqual(["es-pe"]);
    expect(read(black, "g:id")).toEqual([blackId]);
    expect(read(white, "g:id")).toEqual([whiteId]);
    expect(read(black, "g:description")).toEqual(["Precisión < 1 mm & colores. Dos modos."]);
    expect(read(black, "g:title")[0]).toContain("Ratón & edición 🖱️");
    expect(read(white, "g:link")).toEqual([origin + "/productos/mouse-prueba?color=blanco"]);
    expect(read(black, "g:image_link")[0]).toMatch(/\/negro\.webp$/);
    expect(read(white, "g:image_link")[0]).toMatch(/\/blanco\.webp$/);
    expect(read(white, "g:additional_image_link").join()).not.toContain("negro.webp");
    expect(read(black, "g:price")).toEqual(["109.90 PEN"]);
    expect(read(white, "g:price")).toEqual(["119.00 PEN"]);
    expect(read(black, "g:availability")).toEqual(["in_stock"]);
    expect(read(white, "g:availability")).toEqual(["out_of_stock"]);
    expect(read(black, "g:condition")).toEqual(["new"]);
    expect(read(white, "g:condition")).toEqual(["used"]);
    expect(read(black, "g:gtin")).toEqual(["4006381333931"]);
    expect(read(white, "g:gtin")).toEqual([]);
    expect(read(black, "g:mpn")).toEqual(["MODEL-01"]);
    expect(read(white, "g:mpn")).toEqual([]);
    expect(read(white, "g:attribute_value")).toEqual(["SKU-BLANCO"]);
    expect(read(white, "g:item_group_id")).toEqual(read(black, "g:item_group_id"));
    expect(read(white, "g:item_group_id")[0]).toHaveLength(49);
    expect(read(white, "g:variant_option")).toEqual(["colorBlanco"]);
    expect(result.coverage).toEqual({ activeVariants: 2, includedProducts: 1, items: 2 });
    expect(result.xml).not.toMatch(/<(g:shipping|g:identifier_exists|g:sku)>/);
  });

  it("conserva el ID al cambiar precio y no mezcla revisiones ni repite URLs ambiguas", () => {
    const sample = product();
    const white = sample.variants.find(({ id }) => id === whiteId);
    if (!white) throw new Error("Falta la variante de prueba");
    white.priceCents = 9000;
    white.attributes.revision = "V3";
    sample.variants.push(variant({ id: "duplicado", sku: "DUPLICADO" }));
    const result = buildGoogleMerchantRss([sample], day);
    expect(result.xml).toContain(`<g:id>${whiteId}</g:id>`);
    expect(result.xml).toContain("90.00 PEN");
    expect(result.xml).not.toMatch(/g:item_group_id|DUPLICADO/);
    expect(result.coverage.items).toBe(2);
  });

  it("rechaza imágenes no aptas e impide publicar un catálogo vacío", () => {
    const small = media("small.webp");
    small.asset.width = 300;
    expect(buildGoogleMerchantRss([product({ media: [small] })], day).coverage.items).toBe(2);
    expect(() =>
      buildGoogleMerchantRss([product({ media: [small] })], Date.UTC(2027, 0, 31))
    ).toThrow();
    expect(() => buildGoogleMerchantRss([])).toThrow();
  });

  it("responde con RSS y ETag, y ante fallos devuelve 503 sin caché", async () => {
    const read = vi.mocked(readGoogleMerchantCatalog);
    const request = new Request(origin + "/feeds/google-merchant.xml");
    read.mockResolvedValue([product()]);
    const response = await GET(request);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/^application\/rss\+xml/);
    expect(await response.text()).toContain("<g:price>109.90 PEN</g:price>");
    const etag = response.headers.get("etag");
    expect(etag).toBeTruthy();
    const cached = await GET(new Request(request, { headers: { "If-None-Match": "W/" + etag } }));
    expect(cached.status).toBe(304);
    expect(await cached.text()).toBe("");
    read.mockResolvedValueOnce([]);
    read.mockRejectedValueOnce(new Error("Internal database error"));
    for (let i = 0; i < 2; i++) {
      const failed = await GET(request);
      expect(failed.status).toBe(503);
      expect(failed.headers.get("cache-control")).toBe("no-store");
      expect(await failed.text()).not.toMatch(/<rss|Internal database/);
    }
  });
});
