import { describe, expect, it } from "vitest";
import { analyticsItem, analyticsPage, analyticsReferrer } from "@/lib/analytics/payload";

describe("GA4 public payload", () => {
  it.each([
    "/admin/products",
    "/auth/completar-perfil",
    "/cuenta/pedidos",
    "/checkout/confirmacion/GP-PRIVADO",
    "/checkout/recuperar",
    "/pago/GP-PRIVADO",
    "/api/pedidos",
  ])("excludes private routes such as %s", (path) => {
    expect(analyticsPage(path)).toBeNull();
  });

  it("groups dynamic routes and never uses a private title or raw query", () => {
    expect(analyticsPage("/productos/modelo-prueba/variante/blanco")).toEqual({
      path: "/productos",
      title: "Ficha de producto",
    });
    expect(analyticsPage("/buscar")).toEqual({ path: "/buscar", title: "Búsqueda" });
    const origin = "https://gamerperu.com";
    expect(analyticsReferrer(origin + "/buscar?q=privado#datos", origin)).toBe(origin + "/buscar");
    expect(analyticsReferrer(origin + "/checkout/confirmacion/GP-PRIVADO", origin)).toBe("");
    expect(analyticsReferrer("https://www.google.com/search?q=privado", origin)).toBe(
      "https://www.google.com/"
    );
    expect(analyticsReferrer("https://cliente.empresa.test/contacto?id=privado", origin)).toBe("");
  });

  it("projects only item data and rejects contacts or malformed prices", () => {
    expect(analyticsItem("GP-REAL-01", "Mouse para juegos", "Blanco", 12990, 2)).toEqual({
      item_id: "GP-REAL-01",
      item_name: "Mouse para juegos",
      item_variant: "Blanco",
      price: 129.9,
      quantity: 2,
    });
    expect(analyticsItem("GP-REAL-01", "cliente@example.test", "Blanco", 12990, 2)).toBeNull();
    expect(analyticsItem("GP-REAL-01", "Mouse", "https://wa.me/51912345678", 12990, 2)).toBeNull();
    expect(analyticsItem("GP-REAL-01", "Mouse", "Blanco", -1, 2)).toBeNull();
  });
});
