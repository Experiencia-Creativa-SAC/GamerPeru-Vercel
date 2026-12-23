import { describe, expect, it } from "vitest";
import { projectProductComparison, type ComparisonProduct } from "@/lib/catalog/product-comparison";
import { ProductComparisonPayloadSchema } from "@/lib/catalog/product-comparison-schema";

const k7 = "018f0026-2000-7000-8000-000000000450";
const a7 = "018f0026-2000-7000-8000-000000000451";
const a9 = "018f0026-2000-7000-8000-000000000452";
const variantId = "018f0026-2000-7000-8000-000000000453";

const owner: ComparisonProduct = {
  id: k7,
  name: "MCHOSE K7 V2 Ultra+",
  slug: "k7",
  categoryId: "mice",
  imageUrl: null,
  fields: [
    { key: "peso", label: "Peso", unit: "g", dataType: "number" },
    { key: "sensor", label: "Sensor", dataType: "string" },
  ],
  variants: [
    {
      id: k7,
      title: "Negro",
      priceCents: 33900,
      inStock: true,
      imageUrl: null,
      values: { peso: "56 ± 3 g", sensor: "Sensor común" },
    },
  ],
};
const alternative: ComparisonProduct = {
  ...owner,
  id: a7,
  name: "MCHOSE A7 V3 Pro+",
  slug: "a7",
  variants: [
    { ...owner.variants[0]!, id: a7, values: { sensor: "Otro sensor" } },
    {
      ...owner.variants[0]!,
      id: variantId,
      title: "Edición clara",
      inStock: false,
      values: { peso: "59 g" },
    },
  ],
};
const mismatched: ComparisonProduct = {
  ...owner,
  id: a9,
  name: "ATK A9 Plus 2.0",
  slug: "a9",
  fields: [{ ...owner.fields[0]!, unit: "kg" }],
};
const config = ProductComparisonPayloadSchema.parse({
  enabled: true,
  current: {},
  fields: ["sensor", "peso"],
  alternatives: [{ productId: a9 }, { productId: a7, variantId, note: "Nota editorial" }],
});
const products = new Map([owner, alternative, mismatched].map((item) => [item.id, item]));

describe("Comparación de catálogo", () => {
  it("conserva el orden, la variante exacta agotada y deja vacíos los valores incompatibles", () => {
    const result = projectProductComparison(k7, config, products);
    expect(result?.models.map(({ product, current }) => [product.id, current])).toEqual([
      [k7, true],
      [a9, false],
      [a7, false],
    ]);
    expect(result?.models[2]).toMatchObject({
      href: "/productos/a7?color=edicion-clara",
      note: "Nota editorial",
      variant: { inStock: false },
    });
    expect(result?.rows.map(({ key, values }) => [key, values])).toEqual([
      ["sensor", ["Sensor común", null, null]],
      ["peso", ["56 ± 3 g", null, "59 g"]],
    ]);
  });

  it("omite referencias eliminadas e impide sustituir silenciosamente una variante elegida", () => {
    expect(projectProductComparison(k7, { ...config, enabled: false }, products)).toBeNull();
    const after = new Map([
      [k7, owner],
      [a7, { ...alternative, variants: [alternative.variants[0]!] }],
    ]);
    expect(projectProductComparison(k7, config, after)).toBeNull();
    const automatic = { ...config, alternatives: [{ productId: a7 }] };
    expect(projectProductComparison(k7, automatic, after)?.models[1]?.variant.id).toBe(a7);
  });

  it("rechaza claves inválidas, selecciones duplicadas y más de tres alternativas", () => {
    for (const input of [
      { ...config, fields: ["peso", "peso"] },
      { ...config, fields: ["Peso no válido"] },
      { ...config, alternatives: [{ productId: a7 }, { productId: a7 }] },
      { ...config, alternatives: Array.from({ length: 4 }, () => ({ productId: a7 })) },
    ])
      expect(ProductComparisonPayloadSchema.safeParse(input).success).toBe(false);
  });
});
