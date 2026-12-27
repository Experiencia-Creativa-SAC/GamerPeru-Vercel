import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_DELIVERY_PRESENTATION,
  deliveryPresentationEditSchema,
  deliveryPresentationOptions,
  deliveryPresentationSchema,
  updateDeliveryPresentation,
} from "@/lib/checkout/delivery-presentation";
import { saveDeliveryPresentation } from "@/lib/checkout/admin-delivery-presentation-actions";
import { productWhatsAppHref } from "@/lib/support/whatsapp";

const { auth, transaction } = vi.hoisted(() => ({ auth: vi.fn(), transaction: vi.fn() }));
vi.mock("@/lib/auth/rbac", () => ({ getVerifiedAuthContext: auth }));
vi.mock("@/db", () => ({ db: { transaction } }));
vi.mock("@/lib/checkout/delivery-presentation-reader", () => ({
  revalidateDeliveryPresentation: vi.fn(),
}));

describe("modalidades públicas de entrega", () => {
  it("activa Express por defecto, con el pago del envío directamente al transportista", () => {
    const options = deliveryPresentationOptions(
      DEFAULT_DELIVERY_PRESENTATION,
      new Set(["GP_SCHEDULED", "GP_URGENT"])
    );
    expect(options.filter((mode) => mode.active).map((mode) => mode.mode)).toEqual([
      "EXPRESS",
      "SCHEDULED",
    ]);
    expect(options[0]).toMatchObject({ recommended: true, cost: { type: "carrier" } });
    expect(options[0]?.coverage).toBe("");
    expect(options[0]?.instructions).toContain("verifica la recepción del pago");
  });

  it("persiste la presentación e identifica una sola recomendación sin duplicar los estados comerciales", () => {
    const rows = deliveryPresentationOptions(DEFAULT_DELIVERY_PRESENTATION, new Set(["GP_PICKUP"]));
    const pickup = rows.find(({ mode }) => mode === "PICKUP")!;
    const edit = deliveryPresentationEditSchema.parse({
      ...pickup,
      name: "Recojo coordinado",
      recommended: true,
      order: 1,
    });
    const config = updateDeliveryPresentation(DEFAULT_DELIVERY_PRESENTATION, "PICKUP", edit);
    const express = rows.find(({ mode }) => mode === "EXPRESS")!;
    const updated = updateDeliveryPresentation(config, "EXPRESS", {
      ...express,
      active: false,
      order: 4,
    });
    const restored = deliveryPresentationSchema.parse(JSON.parse(JSON.stringify(updated)));
    expect(
      deliveryPresentationOptions(restored, new Set(["GP_PICKUP"])).filter(({ active }) => active)
    ).toMatchObject([{ mode: "PICKUP", name: "Recojo coordinado", recommended: true, order: 1 }]);
    expect(updated.modes.PICKUP).not.toHaveProperty("active");
    expect(updated.modes.PICKUP).not.toHaveProperty("recommended");
  });

  it("rechaza importes fijos negativos y símbolos no soportados", () => {
    const [express] = deliveryPresentationOptions(DEFAULT_DELIVERY_PRESENTATION, new Set());
    expect(
      deliveryPresentationEditSchema.safeParse({ ...express, cost: { type: "fixed", cents: -1 } })
        .success
    ).toBe(false);
    expect(
      deliveryPresentationEditSchema.safeParse({ ...express, icon: "custom-svg" }).success
    ).toBe(false);
  });

  it("rechaza el guardado sin el permiso de entregas antes de acceder a la base de datos", async () => {
    auth.mockResolvedValue({ status: "READY", permissions: new Set(["catalog:manage"]) });
    expect(await saveDeliveryPresentation("EXPRESS", {})).toEqual({
      ok: false,
      message: "Acceso denegado.",
    });
    expect(transaction).not.toHaveBeenCalled();
  });

  it("incluye la modalidad y conserva los datos de compra sin sumar el flete", () => {
    const href = productWhatsAppHref({
      name: "Producto de prueba",
      color: "Negro/Dorado",
      variant: "8K",
      quantity: 2,
      unitPriceCents: 25990,
      deliveryName: "Delivery Express",
      productUrl: "https://gamerperu.com/productos/prueba",
    });
    const message = new URL(href!).searchParams.get("text");
    expect(message).toBe(
      [
        "Hola, quiero comprar Producto de prueba.",
        "Variante: 8K · Color: Negro/Dorado",
        "Cantidad: 2",
        "Precio unitario: S/ 259.90",
        "Modalidad de entrega: Delivery Express",
        "https://gamerperu.com/productos/prueba",
      ].join("\n")
    );
  });
});
