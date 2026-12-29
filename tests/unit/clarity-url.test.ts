import { describe, expect, it } from "vitest";
import { isClarityPublicUrl, isClaritySafeReferrer } from "@/lib/analytics/clarity-url";

const origin = "https://gamerperu.com";

describe("Clarity URL policy", () => {
  it.each([
    "/",
    "/carrito",
    "/productos?sort=precio-menor&precio_max=200&marca=mchose&page=3",
    "/productos?stock=1&marca=atk",
    "/productos/mchose-k7-v2-ultra?color=white-gold",
    "/categorias/mouses?forma=simetrico&peso_max=72.5",
    "/marcas/atk?categoria=mouses&polling_min=1000",
  ])("permits the public storefront URL %s", (path) => {
    expect(isClarityPublicUrl(new URL(path, origin), origin)).toBe(true);
  });

  it.each([
    "/buscar?q=nombre",
    "/checkout",
    "/checkout/confirmacion/GP-PRUEBA",
    "/checkout/recuperar",
    "/cuenta/pedidos",
    "/admin",
    "/auth/login",
    "/productos?token=sintetico",
    "/productos?email=prueba%40example.com",
    "/productos?Q=busqueda",
    "/productos?stock=token-privado",
    "/productos/atk?color=white-gold&color=black",
    "/productos/atk?color=GP-1234",
    "/productos/atk?color=123456789",
    "/productos/atk?color=id-abcabcab-abcd-4abc-8abc-abcabcabcabc",
    "/productos/atk?color=abc%2Fdef",
    "/productos/atk#identificador",
    "/carrito?pedido=1",
  ])("excludes %s from recordings", (path) => {
    expect(isClarityPublicUrl(new URL(path, origin), origin)).toBe(false);
  });

  it("rejects referrers whose path, query or fragment may carry private information", () => {
    expect(isClaritySafeReferrer("", origin)).toBe(true);
    expect(isClaritySafeReferrer(origin + "/productos/atk?color=negro", origin)).toBe(true);
    expect(isClaritySafeReferrer(origin + "/buscar?q=nombre", origin)).toBe(false);
    expect(isClaritySafeReferrer("https://example.net/", origin)).toBe(true);
    expect(isClaritySafeReferrer("https://example.net/cuenta?uid=123", origin)).toBe(false);
  });
});
