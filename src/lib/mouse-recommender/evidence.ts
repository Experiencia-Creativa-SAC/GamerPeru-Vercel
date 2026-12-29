import type { MouseOffer } from "./model";

interface SpecificationEvidence {
  weight?: {
    grams: number;
    tolerance?: number;
    comparable?: boolean;
    note?: string;
  };
  weightConflict?: string;
  dimensions?: string;
  shape?: "symmetrical" | "ergonomic";
  modelKey?: string;
  fit?: MouseOffer["fit"];
}

const k7Evidence: SpecificationEvidence = {
  modelKey: "mchose-k7-v2-ultra-plus",
  weight: { grams: 59, tolerance: 2, comparable: true },
  dimensions: "127.1 × 63.8 × 39.8",
  fit: { guidance: "MCHOSE orienta este modelo a manos medianas a grandes, sin un rango en cm." },
};

const evidenceByReference: Record<string, SpecificationEvidence> = {
  "atk-a9-plus-2-0/ATK-A9-PLUS-2.0-WHITE": {
    weightConflict: "El peso registrado está pendiente de cotejo con la caja de esta revisión.",
  },
  "atk-a9-plus-2-0/ATK-A9-PLUS-2-0-BLACK": {
    weightConflict: "El peso registrado está pendiente de cotejo con la caja de esta revisión.",
  },
  "atk-a9-pro-max-white/ATK-A9-PRO-MAX-WHITE": {
    weight: { grams: 56, tolerance: 3, note: "El peso del embalaje excluye skates y receptor." },
  },
  "jinms-x7-ultra-black/JINMS-X7-ULTRA-BLACK": {
    weight: { grams: 56, tolerance: 3, comparable: true },
  },
  "mchose-a7-v3-pro/MCHOSE-A7-V3-PRO-WHITE": {
    shape: "symmetrical",
    dimensions: "125.8 × 63.2 × 39.8",
    weight: { grams: 59, note: "Peso aproximado declarado por MCHOSE." },
    fit: { guidance: "MCHOSE orienta este modelo a manos medianas a grandes, sin un rango en cm." },
  },
  "mchose-k7-v2-ultra/MCHOSE-K7-V2-ULTRA-BLACK-GOLD": k7Evidence,
  "mchose-k7-v2-ultra-white-gold/MCHOSE-K7-V2-ULTRA-WHITE-GOLD": k7Evidence,
};

export function getMouseEvidence(productSlug: string, sku: string): SpecificationEvidence {
  // The two catalog URLs remain independent. Group their confirmed hardware only in the results.
  return evidenceByReference[productSlug + "/" + sku] ?? {};
}
