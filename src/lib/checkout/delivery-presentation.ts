import { z } from "zod";
import { DELIVERY_CODES } from "./delivery";

export const DELIVERY_PRESENTATION_CODE = "GP_DELIVERY_PRESENTATION";
export const PUBLIC_DELIVERY_MODES = ["EXPRESS", "SCHEDULED", "PROVINCES", "PICKUP"] as const;
export const publicDeliveryModeSchema = z.enum(PUBLIC_DELIVERY_MODES);
export type PublicDeliveryMode = z.infer<typeof publicDeliveryModeSchema>;
export const DELIVERY_ICONS = ["bike", "calendar", "package", "pin"] as const;
export const DELIVERY_COST_TYPES = ["fixed", "coordinate", "carrier"] as const;

const costSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("fixed"), cents: z.number().int().min(0).max(1_000_000) }),
  z.object({ type: z.literal("coordinate") }),
  z.object({ type: z.literal("carrier") }),
]);

export const deliveryPresentationFieldsSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(280),
  instructions: z.string().trim().max(2000),
  coverage: z.string().trim().max(250),
  cost: costSchema,
  estimate: z.string().trim().max(120),
  conditions: z.string().trim().max(500),
  icon: z.enum(DELIVERY_ICONS),
  order: z.number().int().min(1).max(99),
});

type DeliveryFields = z.infer<typeof deliveryPresentationFieldsSchema>;

export const deliveryPresentationEditSchema = deliveryPresentationFieldsSchema.extend({
  active: z.boolean(),
  recommended: z.boolean(),
});

export const deliveryPresentationSchema = z.object({
  version: z.literal(1),
  expressActive: z.boolean(),
  recommended: publicDeliveryModeSchema.nullable(),
  modes: z.record(publicDeliveryModeSchema, deliveryPresentationFieldsSchema),
});

export type DeliveryPresentation = z.infer<typeof deliveryPresentationSchema>;
export type DeliveryPresentationOption = DeliveryFields & {
  mode: PublicDeliveryMode;
  active: boolean;
  recommended: boolean;
};

const base = { description: "", instructions: "", coverage: "", estimate: "", conditions: "" };

export const DEFAULT_DELIVERY_PRESENTATION: DeliveryPresentation = {
  version: 1,
  expressActive: true,
  recommended: "EXPRESS",
  modes: {},
};

export const PUBLIC_CHECKOUT_DELIVERY_CODES = {
  SCHEDULED: DELIVERY_CODES.SCHEDULED,
  PROVINCES: DELIVERY_CODES.PROVINCES,
  PICKUP: DELIVERY_CODES.PICKUP,
} as const;

const defaults: Record<PublicDeliveryMode, DeliveryFields> = {
  EXPRESS: {
    ...base,
    name: "Delivery Express",
    description:
      "Solicita tu propio motorizado mediante DiDi o inDrive y recibe tu pedido el mismo día, previa coordinación y según disponibilidad.",
    instructions: [
      "1. Confirma tu pedido con GamerPerú.",
      "2. Solicita un motorizado con el servicio de transporte de tu preferencia.",
      "3. GamerPerú prepara el producto y te envía evidencia fotográfica.",
      "4. Paga el producto por Yape.",
      "5. GamerPerú verifica la recepción del pago antes de entregar el producto al motorizado.",
      "6. Recibe tu producto y paga directamente al motorizado el costo del envío.",
    ].join("\n"),
    estimate: "El mismo día, previa coordinación y según disponibilidad.",
    cost: { type: "carrier" },
    icon: "bike",
    order: 1,
  },
  SCHEDULED: {
    ...base,
    name: "Delivery programado",
    cost: { type: "coordinate" },
    icon: "calendar",
    order: 2,
  },
  PROVINCES: {
    ...base,
    name: "Envíos a provincias",
    cost: { type: "coordinate" },
    icon: "package",
    order: 3,
  },
  PICKUP: {
    ...base,
    name: "Recojo presencial",
    cost: { type: "fixed", cents: 0 },
    icon: "pin",
    order: 4,
  },
};

export function deliveryPresentationOptions(
  config: DeliveryPresentation,
  activeMethods: ReadonlySet<string>
): DeliveryPresentationOption[] {
  return PUBLIC_DELIVERY_MODES.map((mode) => ({
    ...(config.modes[mode] ?? defaults[mode]),
    mode,
    active:
      mode === "EXPRESS"
        ? config.expressActive
        : activeMethods.has(PUBLIC_CHECKOUT_DELIVERY_CODES[mode]),
    recommended: config.recommended === mode,
  })).sort((a, b) => a.order - b.order);
}

export function updateDeliveryPresentation(
  config: DeliveryPresentation,
  mode: PublicDeliveryMode,
  { active, recommended, ...fields }: z.infer<typeof deliveryPresentationEditSchema>
): DeliveryPresentation {
  return {
    ...config,
    expressActive: mode === "EXPRESS" ? active : config.expressActive,
    recommended:
      recommended && active ? mode : config.recommended === mode ? null : config.recommended,
    modes: { ...config.modes, [mode]: fields },
  };
}
