import { STORE_WHATSAPP } from "@/config/features";
import { formatCurrency } from "@/lib/utils/currency";
import { publicEnv } from "@/config/public-env";

/** The store's WhatsApp line: the deployment's override, else the configured store number. */
export function storeWhatsAppNumber(): string | null {
  return publicEnv.NEXT_PUBLIC_WHATSAPP_NUMBER ?? (STORE_WHATSAPP || null);
}

/**
 * wa.me link to the store with a prefilled message, or null while no number is configured:
 * a link that opens WhatsApp without a recipient helps nobody.
 */
export function buildWhatsAppHref(message: string): string | null {
  const number = storeWhatsAppNumber();
  if (!number) return null;
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}

export function productWhatsAppHref(input: {
  name: string;
  variant: string;
  color?: string | number | boolean | null;
  quantity: number;
  unitPriceCents: number;
  deliveryName?: string;
  productUrl?: string | null;
}): string | null {
  return buildWhatsAppHref(
    [
      `Hola, quiero comprar ${input.name}.`,
      `Variante: ${input.variant}${input.color ? ` · Color: ${input.color}` : ""}`,
      `Cantidad: ${input.quantity}`,
      `Precio unitario: ${formatCurrency(input.unitPriceCents)}`,
      input.deliveryName && `Modalidad de entrega: ${input.deliveryName}`,
      input.productUrl,
    ]
      .filter(Boolean)
      .join("\n")
  );
}
