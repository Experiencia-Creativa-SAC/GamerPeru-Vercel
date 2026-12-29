import { describe, expect, it } from "vitest";
import {
  isFreshMouseSnapshot,
  type MouseAnswers,
  type MouseOffer,
} from "@/lib/mouse-recommender/model";
import { parseOptionalDecimal, recommendMouses } from "@/lib/mouse-recommender/recommend";

const answers: MouseAnswers = {
  handLengthCm: null,
  handWidthCm: null,
  grip: null,
  hand: null,
  game: null,
  prefersLight: false,
  maxWeightGrams: null,
  shape: null,
  budgetCents: null,
};

function offer(overrides: Partial<MouseOffer>): MouseOffer {
  return {
    id: "variant",
    modelKey: "model",
    model: "Mouse de prueba",
    brand: "Fixture",
    variant: "Negro",
    href: "/productos/mouse?color=negro",
    image: "https://cdn.gamerperu.com/products/test.webp",
    inStock: true,
    priceCents: 18900,
    shape: null,
    weight: null,
    dimensions: null,
    ...overrides,
  };
}

describe("el recomendador de mouses", () => {
  it("respeta el presupuesto exacto por variante y el stock, incluso con un precio más bajo agotado", () => {
    const negro = offer({ id: "black" });
    const blanco = offer({ id: "white", priceCents: 19500 });
    const discounted = offer({ id: "sale", modelKey: "second", priceCents: 17999 });
    const soldOut = offer({ id: "sold", priceCents: 10_000, inStock: false });

    const result = recommendMouses([blanco, negro, discounted, soldOut], {
      ...answers,
      budgetCents: 18900,
    });
    expect(result.kind).toBe("available");
    if (result.kind === "available") {
      expect(result.matches.map(({ offer }) => offer.id)).toEqual(["sale", "black"]);
    }
    expect(recommendMouses([negro, soldOut], { ...answers, budgetCents: 18899 })).toEqual({
      kind: "budget",
    });
    expect(recommendMouses([soldOut], answers)).toEqual({ kind: "no-stock" });
  });

  it("agrupa colores del mismo modelo, limita a tres y desempata por precio y clave estable", () => {
    const input = [
      offer({ id: "color-white", priceCents: 19500 }),
      offer({ id: "color-black" }),
      offer({ id: "x3", modelKey: "m3", priceCents: 20000 }),
      offer({ id: "x2", modelKey: "m2", priceCents: 20000 }),
      offer({ id: "x4", modelKey: "m4", priceCents: 21500 }),
    ];
    const result = recommendMouses(input, answers);
    expect(result).toEqual(recommendMouses(input.toReversed(), answers));
    if (result.kind !== "available") throw new Error("Missing matches");
    expect(result.matches.map(({ offer }) => offer.id)).toEqual(["color-black", "x2", "x3"]);
  });

  it("no confunde forma simétrica con uso verificado de la mano izquierda", () => {
    const symmetrical = offer({ shape: { value: "symmetrical", verified: true } });
    expect(recommendMouses([symmetrical], { ...answers, hand: "left" })).toEqual({
      kind: "preferences",
    });
    const documented = offer({
      fit: { hands: ["left"], grips: ["claw"], handRange: { min: 16, max: 18.5, grip: "claw" } },
    });
    const result = recommendMouses([documented], {
      ...answers,
      hand: "left",
      grip: "claw",
      handLengthCm: 18.5,
    });
    if (result.kind !== "available") throw new Error("Missing left-hand match");
    expect(result.matches[0]?.reasons).toEqual([
      "Uso con mano izquierda documentado.",
      "Agarre Claw documentado.",
      "El largo coincide con el rango orientativo publicado para este agarre.",
    ]);
  });

  it("muestra criterios de mano y agarre como desconocidos cuando faltan pruebas", () => {
    const result = recommendMouses([offer({})], {
      ...answers,
      hand: "right",
      grip: "palm",
      handLengthCm: 16.25,
      shape: "symmetrical",
    });
    if (result.kind !== "available") throw new Error("Missing comparison");
    expect(result.matches[0]?.unknowns).toEqual([
      "Falta confirmar la forma.",
      "Falta confirmar el ajuste con tu agarre.",
      "Falta confirmar el ajuste para tus medidas.",
    ]);
  });

  it("rechaza pesos registrados, contradictorios o incompletos para el máximo estricto", () => {
    const records = [
      offer({
        id: "catalog",
        weight: { grams: 59, tolerance: null, status: "recorded", comparableUpperBound: null },
      }),
      offer({
        id: "conflict",
        weight: { grams: 56, tolerance: 3, status: "conflict", comparableUpperBound: null },
      }),
      offer({
        id: "without-feet",
        weight: { grams: 56, tolerance: 3, status: "verified", comparableUpperBound: null },
      }),
      offer({
        id: "valid",
        weight: { grams: 59, tolerance: 2, status: "verified", comparableUpperBound: 61 },
      }),
    ];
    expect(recommendMouses(records, { ...answers, maxWeightGrams: 60 })).toEqual({
      kind: "preferences",
    });
    const exact = recommendMouses(records, { ...answers, maxWeightGrams: 61 });
    if (exact.kind !== "available") throw new Error("Missing weight match");
    expect(exact.matches.map(({ offer }) => offer.id)).toEqual(["valid"]);
  });

  it("solo prioriza atributos comprobados que el usuario solicitó", () => {
    const known = offer({
      id: "verified",
      modelKey: "verified",
      priceCents: 35000,
      shape: { value: "symmetrical", verified: true },
    });
    const unknown = offer({
      id: "unknown",
      modelKey: "unknown",
      priceCents: 18000,
      shape: { value: "symmetrical", verified: false },
    });
    const result = recommendMouses([unknown, known], { ...answers, shape: "symmetrical" });
    const noPreference = recommendMouses([known, unknown], answers);
    if (result.kind !== "available" || noPreference.kind !== "available")
      throw new Error("Missing comparison");
    expect(result.matches.map(({ offer }) => offer.id)).toEqual(["verified", "unknown"]);
    expect(noPreference.matches[0]?.offer.id).toBe("unknown");
  });

  it("acepta coma decimal y rechaza valores que no son medidas o precios válidos", () => {
    expect(parseOptionalDecimal("18,42", 7, 35)).toBe(18.42);
    expect(parseOptionalDecimal("18.42", 7, 35)).toBe(18.42);
    for (const value of ["101", "1e2", "18,142", "0", "", "Infinity", "-5"]) {
      expect(parseOptionalDecimal(value, 7, 35)).toBeNull();
    }
    expect(isFreshMouseSnapshot(10_000, 309_999)).toBe(true);
    expect(isFreshMouseSnapshot(10_000, 310_000)).toBe(false);
  });
});
