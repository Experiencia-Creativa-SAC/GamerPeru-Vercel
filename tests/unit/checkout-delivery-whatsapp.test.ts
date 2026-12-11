import { describe, expect, it } from "vitest";
import {
  deliveryPolicySchema,
  nextDeliveryDate,
  paymentAllowed,
  paymentAmounts,
  quoteDelivery,
  type DeliveryPolicy,
} from "@/lib/checkout/delivery";
import { orderWhatsAppHref, whatsappCheckoutSchema } from "@/lib/checkout/whatsapp-checkout";
import { computeRequestFingerprint } from "@/lib/checkout/crypto";

const now = new Date("2026-12-09T02:59:59Z"); // martes a las 21:59 en Lima
const policy: DeliveryPolicy = {
  cutoffs: [
    { day: 2, hour: 22, minute: 0, deliveryDay: 3 },
    { day: 5, hour: 22, minute: 0, deliveryDay: 6 },
  ],
  surchargeCents: 800,
  agencyTransferCents: 500,
  rates: [
    { province: "Lima", district: "Ate", basePriceCents: 1200, available: true },
    {
      province: "Lima",
      district: "Salamanca – Ate",
      parentDistrict: "Ate",
      basePriceCents: 1000,
      available: true,
    },
    {
      province: "Lima",
      district: "Huaycán – Ate",
      parentDistrict: "Ate",
      basePriceCents: 1200,
      available: true,
      maxWeightGrams: 2000,
    },
  ],
};

describe("checkout comercial", () => {
  it("aplica el cierre exacto de Lima y conserva el siguiente día de reparto", () => {
    expect(nextDeliveryDate(policy.cutoffs, now)).toBe("2026-12-09");
    expect(nextDeliveryDate(policy.cutoffs, new Date("2026-12-09T03:00:00Z"))).toBe("2026-12-12");
    expect(nextDeliveryDate(policy.cutoffs, new Date("2026-12-12T03:00:00Z"))).toBe("2026-12-16");
  });

  it("distingue el sector explícito y no acepta una tarifa para otro distrito", () => {
    const location = { province: "Lima", district: "Ate" };
    expect(quoteDelivery("SCHEDULED", policy, location, 100, now)?.shippingCents).toBe(1200);
    expect(
      quoteDelivery("SCHEDULED", policy, location, 100, now, "Salamanca – Ate")?.shippingCents
    ).toBe(1000);
    expect(quoteDelivery("URGENT", policy, location, 100, now, "Salamanca – Ate")).toMatchObject({
      shippingCents: 1800,
      estimatedDate: null,
    });
    expect(
      quoteDelivery(
        "SCHEDULED",
        policy,
        { ...location, district: "Breña" },
        100,
        now,
        "Salamanca – Ate"
      )
    ).toBeNull();
    expect(
      quoteDelivery("SCHEDULED", policy, location, 2100, now, "Huaycán – Ate")?.shippingCents
    ).toBeNull();
    expect(
      quoteDelivery("SCHEDULED", policy, location, null, now, "Huaycán – Ate")?.shippingCents
    ).toBeNull();
  });

  it("separa recojo, traslado a agencia, flete cotizado y contraentrega", () => {
    expect(quoteDelivery("PICKUP", policy, null, null, now)?.shippingCents).toBe(0);
    expect(quoteDelivery("PROVINCES", policy, null, null, now)).toMatchObject({
      shippingCents: null,
      agencyTransferCents: 500,
    });
    expect(paymentAllowed("URGENT", "CASH_ON_DELIVERY", 1800)).toBe(false);
    expect(paymentAllowed("URGENT", "CASH_ON_DELIVERY", 1800, true)).toBe(true);
    expect(paymentAllowed("SCHEDULED", "CASH_ON_DELIVERY", 1000, true)).toBe(true);
    expect(paymentAllowed("SCHEDULED", "CASH_ON_DELIVERY", 0, true)).toBe(false);
    expect(paymentAllowed("URGENT", "CASH_ON_DELIVERY", null, true)).toBe(false);
    expect(paymentAllowed("PICKUP", "CASH_ON_DELIVERY", 800, true)).toBe(false);
    expect(paymentAllowed("PROVINCES", "CASH_ON_DELIVERY", null, true)).toBe(false);
    expect(paymentAllowed("PICKUP", "PAY_ON_PICKUP", 0)).toBe(true);
    expect(paymentAmounts(10_000, 1800, "CASH_ON_DELIVERY")).toEqual({
      advance: 1800,
      balance: 10_000,
      knownTotal: 11_800,
    });
    expect(paymentAmounts(10_000, 1000, "CASH_ON_DELIVERY")).toEqual({
      advance: 1000,
      balance: 10_000,
      knownTotal: 11_000,
    });
    expect(paymentAmounts(10_000, null, "PLIN_MANUAL", 500)).toEqual({
      advance: 10_500,
      balance: 0,
      knownTotal: 10_500,
    });
    expect(
      deliveryPolicySchema.safeParse({ ...policy, rates: [...policy.rates, policy.rates[0]] })
        .success
    ).toBe(false);
  });

  const pickup = {
    checkoutAttemptId: "f97e331a-38a1-4cf9-94ad-a9945dc7adaa",
    contactName: "Cliente de prueba",
    contactPhone: "999000111",
    customerEmail: "",
    modality: "PICKUP",
    paymentMethodCode: "PAY_ON_PICKUP",
    deliveryAddress: null,
    confirmedAddress: null,
    rateDistrict: null,
    provinceDestination: null,
    reviewedSubtotalCents: 1000,
    reviewedShippingCents: 0,
    reviewedAgencyTransferCents: 0,
    reviewedTotalCents: 1000,
    reviewedDeliveryDate: null,
  };

  it("acepta invitados sin correo ni dirección para recojo y exige confirmación para delivery", () => {
    expect(whatsappCheckoutSchema.safeParse(pickup).success).toBe(true);
    expect(whatsappCheckoutSchema.safeParse({ ...pickup, modality: "SCHEDULED" }).success).toBe(
      false
    );
    expect(whatsappCheckoutSchema.safeParse({ ...pickup, contactPhone: "123" }).success).toBe(
      false
    );
  });

  it("vincula los cambios del medio de entrega a la huella de idempotencia", () => {
    const input = {
      sourceCartId: "cart",
      shippingMethodCode: "GP_PICKUP",
      paymentMethodCode: "PAY_ON_PICKUP",
      customerEmail: "",
      deliveryAddress: null,
    };
    const key = "synthetic-secret-for-checkout-tests";
    expect(
      computeRequestFingerprint({ ...input, whatsapp: { name: "Ana", phone: "999000111" } }, key)
    ).not.toBe(
      computeRequestFingerprint({ ...input, whatsapp: { name: "Ana", phone: "999000112" } }, key)
    );
  });

  it("comunica el flete pendiente, el traslado y la variante sin exponer correo o DNI", () => {
    const href = orderWhatsAppHref(
      "GP-TEST0001",
      10_000,
      {
        contactName: "Cliente de prueba",
        modality: "PROVINCES",
        payment: "PLIN_MANUAL",
        shippingCents: null,
        agencyTransferCents: 500,
        rateDistrict: null,
        advanceCents: 10_500,
        advanceReceivedCents: 0,
        balanceCents: 0,
        estimatedDate: null,
        provinceDestination: {
          department: "Cusco",
          province: "Cusco",
          district: "Wanchaq",
          agency: "Shalom",
        },
      },
      null,
      [{ productNameSnapshot: "Mouse", variantTitleSnapshot: "Blanco", quantity: 2 }]
    );
    const text = new URL(href!).searchParams.get("text");
    expect(text).toContain("GP-TEST0001");
    expect(text).toContain("2 × Mouse (Blanco)");
    expect(text).toContain("Traslado hasta la agencia");
    expect(text).toContain("transporte por cotizar");
    expect(text).not.toMatch(/correo|DNI/);
  });

  it("separa las secciones de contraentrega y conserva el mapa y el adelanto", () => {
    const href = orderWhatsAppHref(
      "GP-TEST0002",
      10_900,
      {
        contactName: "Cliente de prueba",
        modality: "URGENT",
        payment: "CASH_ON_DELIVERY",
        shippingCents: 1800,
        agencyTransferCents: 0,
        rateDistrict: "Miraflores",
        advanceCents: 1800,
        advanceReceivedCents: 0,
        balanceCents: 10_900,
        estimatedDate: "2026-12-12",
        provinceDestination: null,
      },
      {
        streetAddress: "Av. Larco 400",
        apartmentSuite: null,
        district: "Miraflores",
        province: "Lima",
        department: "Lima",
        referenceNotes: "Puerta principal",
      },
      [{ productNameSnapshot: "Mouse", variantTitleSnapshot: "Negro", quantity: 1 }]
    );
    const text = new URL(href!).searchParams.get("text")!;
    expect(text.split("\n\n").map((section) => section.split("\n")[0])).toEqual([
      "*Pedido:* GP-TEST0002",
      "*Cliente:* Cliente de prueba",
      "*Productos*",
      expect.stringContaining("*Subtotal:*"),
      "*Datos de entrega*",
      "*Método de pago*",
    ]);
    expect(text).toMatch(/\*Delivery:\* S\/\s*18\.00/);
    expect(text).toMatch(/\*Total:\* S\/\s*127\.00/);
    expect(text).toMatch(/Delivery a pagar por adelantado: S\/\s*18\.00/);
    expect(text).toContain("https://www.google.com/maps/");
    expect(text).not.toMatch(
      /Fecha estimada|Solo productos a pagar|confirmará el pedido|2026-12-12/
    );
  });
});
