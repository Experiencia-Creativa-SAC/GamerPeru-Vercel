// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { WhatsAppCheckout } from "@/components/checkout/whatsapp-checkout";
import { trackBeginCheckout, trackWhatsApp } from "@/lib/analytics/ga4";
import { submitWhatsAppCheckoutAction } from "@/lib/checkout/actions";
import type { CheckoutContextDTO } from "@/lib/checkout/types";

vi.mock("@/lib/checkout/actions", () => ({
  loadWhatsAppCheckoutContextAction: vi.fn(),
  submitWhatsAppCheckoutAction: vi.fn(),
}));
vi.mock("@/lib/analytics/consent", () => ({ useAnalyticsConsent: () => "granted" }));
vi.mock("@/lib/analytics/ga4", () => ({ trackBeginCheckout: vi.fn(), trackWhatsApp: vi.fn() }));

it("reports checkout intent and the successful WhatsApp handoff without sending contact or order data", async () => {
  const configuration: CheckoutContextDTO = {
    auth: { status: "GUEST", addresses: [] },
    cart: {
      currency: "PEN",
      subtotalCents: 12990,
      itemCount: 1,
      items: [
        {
          variantId: "variant-publica",
          productId: "producto-publico",
          productName: "Mouse de prueba",
          productSlug: "mouse-prueba",
          sku: "GP-TEST",
          quantity: 1,
          priceCents: 12990,
          lineTotalCents: 12990,
          attributes: { color: "Blanco" },
          primaryMedia: null,
        },
      ],
    },
    shippingMethods: [],
    paymentMethods: [{ code: "PAY_ON_PICKUP", name: "Pago al recoger" }],
    whatsapp: {
      contact: null,
      cartWeightGrams: null,
      serverNow: "2026-12-27T10:00:00Z",
      policies: {
        PICKUP: {
          agencyTransferCents: 0,
          cashOnDeliveryEnabled: false,
          surchargeCents: 0,
          cutoffs: [{ day: 3, hour: 22, minute: 0, deliveryDay: 6 }],
          rates: [],
        },
      },
    },
  };
  const submit = vi.mocked(submitWhatsAppCheckoutAction);
  submit.mockResolvedValueOnce({
    success: false,
    code: "INVALID_INPUT",
    error: "Solicitud inválida",
  });
  submit.mockResolvedValueOnce({
    success: true,
    orderNumber: "GP-PRIVADO",
    totalCents: 12990,
    currency: "PEN",
    paymentStatus: "UNPAID",
    replayed: false,
    whatsappHref: "#handoff-de-prueba",
  });
  render(<WhatsAppCheckout context={configuration} />);
  expect(trackBeginCheckout).toHaveBeenCalledExactlyOnceWith([
    {
      item_id: "GP-TEST",
      item_name: "Mouse de prueba",
      item_variant: "Blanco",
      price: 129.9,
      quantity: 1,
    },
  ]);
  fireEvent.change(screen.getByLabelText("Nombre y apellido"), {
    target: { value: "Cliente de prueba" },
  });
  fireEvent.change(screen.getByLabelText("Celular o WhatsApp"), { target: { value: "999999999" } });
  fireEvent.change(screen.getByLabelText(/Correo electrónico/), {
    target: { value: "prueba@example.test" },
  });
  fireEvent.click(screen.getByRole("radio", { name: /Recojo gratuito/ }));
  fireEvent.click(screen.getByRole("radio", { name: "Pago al recoger" }));
  fireEvent.click(screen.getByRole("button", { name: "Finalizar pedido por WhatsApp" }));
  await screen.findByRole("alert");
  expect(trackWhatsApp).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Finalizar pedido por WhatsApp" }));
  await waitFor(() => expect(trackWhatsApp).toHaveBeenCalledExactlyOnceWith("checkout"));
  expect(submit).toHaveBeenCalledTimes(2);
});
