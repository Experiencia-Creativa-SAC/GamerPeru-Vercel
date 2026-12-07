import { z } from "zod";
import { formatCurrency } from "@/lib/utils/currency";
import { buildWhatsAppHref } from "@/lib/support/whatsapp";
import type { ValidatedBaseAddressData } from "@/lib/account/address-validation";
import {
  AGENCIES,
  DELIVERY_NAMES,
  PAYMENT_NAMES,
  addressSearch,
  googleMapsLink,
  modalitySchema,
} from "./delivery";
import { deliveryAddressInputSchema } from "./validation";
import type { WhatsAppOrderDetails } from "./types";

const money = z.number().int().nonnegative().max(2_147_483_647);
const location = z.string().trim().min(1, "Completa la ubicación de entrega.").max(100);

export const whatsappCheckoutSchema = z
  .object({
    checkoutAttemptId: z.string().uuid(),
    contactName: z.string().trim().min(3, "Escribe tu nombre y apellido.").max(150),
    contactPhone: z
      .string()
      .trim()
      .regex(/^(?:\+?51[ -]?)?9\d{8}$/, "Ingresa un celular peruano válido."),
    customerEmail: z.union([
      z.string().trim().toLowerCase().email("Revisa tu correo.").max(255),
      z.literal(""),
    ]),
    modality: modalitySchema,
    paymentMethodCode: z.enum([
      "YAPE_MANUAL",
      "PLIN_MANUAL",
      "TRANSFER_MANUAL",
      "CASH_ON_DELIVERY",
      "PAY_ON_PICKUP",
    ]),
    deliveryAddress: deliveryAddressInputSchema.nullable(),
    confirmedAddress: z.string().max(1500).nullable(),
    rateDistrict: location.nullable(),
    provinceDestination: z
      .object({
        department: location,
        province: location,
        district: location,
        agency: z.enum(AGENCIES),
      })
      .nullable(),
    reviewedSubtotalCents: money,
    reviewedShippingCents: money.nullable(),
    reviewedAgencyTransferCents: money,
    reviewedTotalCents: money,
    reviewedDeliveryDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable(),
  })
  .superRefine((value, context) => {
    const local = value.modality === "SCHEDULED" || value.modality === "URGENT";
    if (
      local !== Boolean(value.deliveryAddress) ||
      local !== Boolean(value.confirmedAddress) ||
      local !== Boolean(value.rateDistrict)
    ) {
      context.addIssue({
        code: "custom",
        path: ["deliveryAddress"],
        message: "Confirma la dirección de entrega.",
      });
    }
    if ((value.modality === "PROVINCES") !== Boolean(value.provinceDestination)) {
      context.addIssue({
        code: "custom",
        path: ["provinceDestination"],
        message: "Completa el destino y la agencia preferida.",
      });
    }
    if (
      value.deliveryAddress?.mode === "INLINE" &&
      (value.deliveryAddress.address.referenceNotes?.length ?? 0) > 300
    ) {
      context.addIssue({
        code: "custom",
        path: ["deliveryAddress"],
        message: "La referencia no puede superar 300 caracteres.",
      });
    }
  });

type MessageItem = {
  productNameSnapshot: string;
  variantTitleSnapshot: string | null;
  quantity: number;
};

export function orderWhatsAppHref(
  orderNumber: string,
  subtotalCents: number,
  details: WhatsAppOrderDetails,
  address: Pick<
    ValidatedBaseAddressData,
    "streetAddress" | "apartmentSuite" | "district" | "department" | "province" | "referenceNotes"
  > | null,
  items: MessageItem[]
) {
  const destination = details.provinceDestination;
  const shipping =
    details.shippingCents === null ? "Por confirmar" : formatCurrency(details.shippingCents);
  const total =
    details.shippingCents === null
      ? `${formatCurrency(subtotalCents + details.agencyTransferCents)} + transporte por cotizar`
      : formatCurrency(subtotalCents + details.shippingCents);
  return buildWhatsAppHref(
    [
      `Hola, quisiera coordinar el pedido ${orderNumber}.`,
      `Cliente: ${details.contactName}`,
      ...items.map(
        (item) =>
          `• ${item.quantity} × ${item.productNameSnapshot} (${item.variantTitleSnapshot ?? "Estándar"})`
      ),
      `Subtotal: ${formatCurrency(subtotalCents)}`,
      `Entrega: ${DELIVERY_NAMES[details.modality]}`,
      address &&
        `Dirección: ${[address.streetAddress, address.apartmentSuite, address.district, address.province, address.department].filter(Boolean).join(", ")}`,
      address?.referenceNotes && `Referencia: ${address.referenceNotes}`,
      address && googleMapsLink(addressSearch(address)),
      details.rateDistrict && `Distrito o sector tarifario: ${details.rateDistrict}`,
      destination &&
        `Destino: ${destination.district}, ${destination.province}, ${destination.department} · Agencia: ${destination.agency}`,
      `Fecha estimada: ${details.estimatedDate ?? "Por coordinar"}`,
      `Transporte: ${shipping}`,
      details.modality === "PROVINCES" &&
        `Traslado hasta la agencia: ${formatCurrency(details.agencyTransferCents)}`,
      `Pago: ${PAYMENT_NAMES[details.payment]}`,
      `${details.payment === "CASH_ON_DELIVERY" ? "Delivery a pagar por adelantado" : "Adelanto requerido"}: ${formatCurrency(details.advanceCents)}`,
      `${details.payment === "CASH_ON_DELIVERY" ? "Solo productos a pagar a Dinsides al recibir" : "Saldo pendiente"}: ${formatCurrency(details.balanceCents)}`,
      details.payment === "CASH_ON_DELIVERY" &&
        "GamerPerú confirmará el pedido y reservará el stock al verificar el adelanto.",
      `Total: ${total}`,
    ]
      .filter(Boolean)
      .join("\n")
  );
}
