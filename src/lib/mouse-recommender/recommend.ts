import { GRIP_LABELS, SHAPE_LABELS, type MouseAnswers, type MouseOffer } from "./model";

interface Recommendation {
  offer: MouseOffer;
  reasons: string[];
  unknowns: string[];
}

export type MouseRecommendations =
  | { kind: "available"; matches: Recommendation[] }
  | { kind: "no-stock" | "budget" | "preferences" };

function evaluate(offer: MouseOffer, answers: MouseAnswers) {
  const { fit, shape, weight } = offer;
  const { hand, grip, handLengthCm, maxWeightGrams } = answers;

  if (hand && fit?.hands && !fit.hands.includes(hand)) return null;
  if (hand === "left" && !fit?.hands?.includes("left")) return null;
  if (answers.shape && shape && shape.value !== answers.shape) return null;
  if (maxWeightGrams !== null) {
    const ceiling = weight?.comparableUpperBound ?? null;
    if (weight?.status !== "verified" || ceiling === null || ceiling > maxWeightGrams) return null;
  }

  const reasons: string[] = [];
  const unknowns: string[] = [];
  let confirmed = 0;
  let preferredWeight = 0;

  if (answers.shape && shape?.verified) {
    reasons.push("Forma " + SHAPE_LABELS[shape.value].toLowerCase() + " comprobada.");
    confirmed++;
  } else if (answers.shape) {
    unknowns.push(
      shape ? "La forma está registrada, pendiente de verificación." : "Falta confirmar la forma."
    );
  }

  if (hand && fit?.hands?.includes(hand)) {
    reasons.push(
      hand === "left" ? "Uso con mano izquierda documentado." : "Uso con mano derecha documentado."
    );
    confirmed++;
  }

  if (grip && fit?.grips?.includes(grip)) {
    reasons.push("Agarre " + GRIP_LABELS[grip] + " documentado.");
    confirmed++;
  } else if (grip) {
    unknowns.push("Falta confirmar el ajuste con tu agarre.");
  }

  const range = fit?.handRange;
  if (handLengthCm !== null) {
    if (range && range.grip === grip && handLengthCm >= range.min && handLengthCm <= range.max) {
      reasons.push("El largo coincide con el rango orientativo publicado para este agarre.");
      confirmed++;
    } else {
      unknowns.push("Falta confirmar el ajuste para tus medidas.");
    }
  }

  if (maxWeightGrams !== null) {
    reasons.push("El límite superior documentado del peso cumple tu máximo.");
    confirmed++;
  }

  const prefersLight =
    answers.prefersLight || answers.game === "tactical" || answers.game === "tracking";
  if (prefersLight && weight?.status === "verified" && weight.comparableUpperBound !== null) {
    // Prefer lighter options only when the verified measurement establishes the same usable basis.
    if (weight.comparableUpperBound <= 70) {
      preferredWeight = 71 - weight.comparableUpperBound;
      reasons.push("Peso verificado dentro de la referencia de hasta 70 g de la guía.");
    }
  } else if (answers.prefersLight && maxWeightGrams === null) {
    unknowns.push("Falta un peso comparable para ordenar por ligereza.");
  }

  if (answers.budgetCents !== null) reasons.push("Dentro de tu presupuesto.");
  if (reasons.length === 0) reasons.push("Variante disponible para comparar.");

  return { offer, reasons, unknowns, confirmed, preferredWeight };
}

export function recommendMouses(
  offers: readonly MouseOffer[],
  answers: MouseAnswers
): MouseRecommendations {
  const available = offers.filter(
    (offer) => offer.inStock && Number.isSafeInteger(offer.priceCents) && offer.priceCents > 0
  );
  if (!available.length) return { kind: "no-stock" };

  const budget = answers.budgetCents;
  const affordable = available.filter(({ priceCents }) => budget === null || priceCents <= budget);
  if (!affordable.length) return { kind: "budget" };

  const ranked = affordable
    .map((offer) => evaluate(offer, answers))
    .filter((match) => match !== null)
    .sort(
      (a, b) =>
        b.confirmed - a.confirmed ||
        b.preferredWeight - a.preferredWeight ||
        a.offer.priceCents - b.offer.priceCents ||
        a.offer.id.localeCompare(b.offer.id)
    );

  const matches: Recommendation[] = [];
  const seen = new Set<string>();
  for (const { offer, reasons, unknowns } of ranked) {
    if (seen.has(offer.modelKey)) continue;
    seen.add(offer.modelKey);
    matches.push({ offer, reasons: reasons.slice(0, 3), unknowns });
    if (matches.length === 3) break;
  }
  return matches.length ? { kind: "available", matches } : { kind: "preferences" };
}

/** Parse Spanish comma or decimal point without accepting exponents or grouping separators. */
export function parseOptionalDecimal(value: string, min: number, max: number): number | null {
  const input = value.trim();
  if (!input || !/^\d+(?:[,.]\d{1,2})?$/.test(input)) return null;
  const number = Number(input.replace(",", "."));
  return number >= min && number <= max ? number : null;
}
