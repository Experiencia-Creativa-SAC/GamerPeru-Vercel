import { z } from "zod";

export const DELIVERY_NAMES = {
  SCHEDULED: "Delivery programado",
  URGENT: "Delivery urgente",
  PICKUP: "Recojo gratuito",
  PROVINCES: "Envío a provincias",
} as const;

export const DELIVERY_CODES = {
  SCHEDULED: "GP_SCHEDULED",
  URGENT: "GP_URGENT",
  PICKUP: "GP_PICKUP",
  PROVINCES: "GP_PROVINCES",
} as const;

export const PAYMENT_NAMES = {
  YAPE_MANUAL: "Yape",
  PLIN_MANUAL: "Plin",
  TRANSFER_MANUAL: "Transferencia bancaria",
  CASH_ON_DELIVERY: "Pago contraentrega",
  PAY_ON_PICKUP: "Pago al recoger",
} as const;

export const AGENCIES = ["Shalom", "Olva Courier", "Marvisur", "Por coordinar"] as const;
export const DELIVERY_COURIER = "Dinsides Courier";
export const INDIVIDUAL_COURIER_PICKUP_CENTS = 800;
export const modalitySchema = z.enum(["SCHEDULED", "URGENT", "PICKUP", "PROVINCES"]);
export type DeliveryModality = z.infer<typeof modalitySchema>;
export type WhatsAppPayment = keyof typeof PAYMENT_NAMES;

const money = z.number().int().min(0).max(1_000_000);
const place = z.string().trim().min(1).max(100);
const cutoffSchema = z.object({
  day: z.number().int().min(0).max(6),
  hour: z.number().int().min(0).max(23),
  minute: z.number().int().min(0).max(59),
  deliveryDay: z.number().int().min(0).max(6),
});
export const deliveryPolicySchema = z
  .object({
    surchargeCents: money,
    agencyTransferCents: money.default(0),
    cashOnDeliveryEnabled: z.boolean().default(false),
    cutoffs: z.array(cutoffSchema).min(1).max(7),
    rates: z
      .array(
        z.object({
          province: z.enum(["Lima", "Callao", "Huarochirí"]),
          district: place,
          parentDistrict: place.optional(),
          basePriceCents: money,
          available: z.boolean(),
          maxWeightGrams: z.number().int().positive().max(1_000_000).nullable().optional(),
          requiresDimensionCheck: z.boolean().optional(),
          conditions: z.string().trim().max(300).optional(),
        })
      )
      .max(150),
  })
  .superRefine(({ rates, cutoffs }, ctx) => {
    const keys = rates.map((rate) => districtKey(rate.province, rate.district));
    if (new Set(keys).size !== keys.length) {
      ctx.addIssue({ code: "custom", path: ["rates"], message: "Hay distritos repetidos." });
    }
    if (cutoffs.some((cutoff) => cutoff.day === cutoff.deliveryDay)) {
      ctx.addIssue({
        code: "custom",
        path: ["cutoffs"],
        message: "El cierre debe anteceder al día de reparto.",
      });
    }
  });

export type DeliveryPolicy = z.input<typeof deliveryPolicySchema>;
export type DeliveryLocation = { province: string; district: string };

const limaClock = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Lima",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function nextDeliveryDate(cutoffs: DeliveryPolicy["cutoffs"], now: Date): string {
  const parts = Object.fromEntries(
    limaClock.formatToParts(now).map(({ type, value }) => [type, Number(value)])
  );
  const localDay = new Date(Date.UTC(parts.year!, parts.month! - 1, parts.day));
  const weekday = localDay.getUTCDay();
  const minutes = parts.hour! * 60 + parts.minute!;
  const offsets = cutoffs.map(({ day, hour, minute, deliveryDay }) => {
    let toCutoff = (day + 7 - weekday) % 7;
    if (toCutoff === 0 && minutes >= hour * 60 + minute) toCutoff = 7;
    return toCutoff + ((deliveryDay + 7 - day) % 7);
  });
  localDay.setUTCDate(localDay.getUTCDate() + Math.min(...offsets));
  return localDay.toISOString().slice(0, 10);
}

const normalize = (value: string) =>
  value
    .trim()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/\s+/g, " ")
    .toLowerCase();

export function districtKey(province: string, district: string): string {
  return `${normalize(province)}:${normalize(district)}`;
}

export function quoteDelivery(
  modality: DeliveryModality,
  policy: DeliveryPolicy,
  location: DeliveryLocation | null,
  weightGrams: number | null,
  now: Date,
  rateDistrict?: string | null
) {
  if (modality === "PICKUP")
    return {
      shippingCents: 0,
      agencyTransferCents: 0,
      baseLogisticsCents: 0,
      urgencySurchargeCents: 0,
      estimatedDate: null,
      conditions: null,
    };
  if (modality === "PROVINCES")
    return {
      shippingCents: null,
      agencyTransferCents: policy.agencyTransferCents ?? 0,
      baseLogisticsCents: policy.agencyTransferCents ?? 0,
      urgencySurchargeCents: 0,
      estimatedDate: null,
      conditions: null,
    };
  if (!location) return null;
  const selected = districtKey(location.province, rateDistrict ?? location.district);
  const key = districtKey(location.province, location.district);
  const rate = policy.rates.find(
    (row) =>
      row.available &&
      districtKey(row.province, row.district) === selected &&
      (key === selected ||
        (row.parentDistrict && key === districtKey(row.province, row.parentDistrict)))
  );
  if (!rate) return null;
  const needsQuote =
    rate.requiresDimensionCheck === true ||
    (rate.maxWeightGrams != null && (weightGrams == null || weightGrams > rate.maxWeightGrams));
  const urgencySurchargeCents = modality === "URGENT" ? policy.surchargeCents : 0;
  return {
    shippingCents: needsQuote ? null : rate.basePriceCents + urgencySurchargeCents,
    agencyTransferCents: 0,
    baseLogisticsCents: needsQuote ? null : rate.basePriceCents,
    urgencySurchargeCents,
    estimatedDate:
      modality === "SCHEDULED" && !needsQuote ? nextDeliveryDate(policy.cutoffs, now) : null,
    conditions: rate.conditions ?? null,
  };
}

export function paymentAllowed(
  modality: DeliveryModality,
  code: WhatsAppPayment,
  shippingCents: number | null,
  cashOnDeliveryEnabled = false
) {
  if (code === "CASH_ON_DELIVERY")
    return (
      cashOnDeliveryEnabled &&
      (modality === "SCHEDULED" || modality === "URGENT") &&
      shippingCents !== null &&
      shippingCents > 0
    );
  if (code === "PAY_ON_PICKUP") return modality === "PICKUP";
  return true;
}

export function paymentAmounts(
  subtotal: number,
  shipping: number | null,
  payment: WhatsAppPayment,
  agencyTransferCents = 0
) {
  const knownTotal = subtotal + (shipping ?? agencyTransferCents);
  const advance =
    payment === "PAY_ON_PICKUP" ? 0 : payment === "CASH_ON_DELIVERY" ? (shipping ?? 0) : knownTotal;
  return { knownTotal, advance, balance: knownTotal - advance };
}

export function addressSearch(address: {
  streetAddress: string;
  apartmentSuite?: string | null;
  district: string;
  province: string;
  department: string;
}) {
  return [address.streetAddress, address.district, address.province, address.department, "Perú"]
    .filter(Boolean)
    .join(", ");
}

export function googleMapsLink(query: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function addressConfirmationKey(
  address: Parameters<typeof addressSearch>[0] & {
    postalCode?: string | null;
    referenceNotes?: string | null;
  }
): string {
  return JSON.stringify([
    addressSearch(address),
    address.apartmentSuite?.trim() ?? "",
    address.postalCode?.trim() ?? "",
    address.referenceNotes?.trim() ?? "",
  ]);
}
