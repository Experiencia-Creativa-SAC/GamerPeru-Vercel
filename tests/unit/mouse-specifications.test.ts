import { describe, expect, it } from "vitest";
import { buildMousePdpSpecifications } from "@/lib/catalog/mouse-pdp-specifications";
import {
  MOUSE_HIGHLIGHTS,
  mouseLegacyValues,
  mouseSpecificationFields,
} from "@/lib/catalog/mouse-specifications";
import { parseProductPdpConfig } from "@/lib/catalog/product-pdp-config";
import type {
  ProductSpecificationDetail,
  ProductVariantDetail,
} from "@/lib/catalog/product-detail-types";

const variantId = "018f8000-0000-7000-8000-000000000201";
const anotherId = "018f8000-0000-7000-8000-000000000202";
const specification = (specValues: Record<string, unknown>): ProductSpecificationDetail => ({
  id: "spec",
  productId: "product",
  schemaId: "mouse",
  schemaVersion: 1,
  specValues,
  schema: { id: "mouse", categoryId: "mouses", schemaVersion: 1, fieldDefinitions: [] },
});
const legacy = (label: string, value: string) => ({ label, value, note: "" });
const variant = (id: string, weightGrams: number | null): ProductVariantDetail => ({
  id,
  productId: "product",
  sku: id,
  title: id,
  priceCents: 10_000,
  compareAtPriceCents: null,
  weightGrams,
  displayOrder: 0,
  status: "ACTIVE",
  attributes: {},
});

describe("Mouse specifications", () => {
  it("uses the eight slots in reading order and keeps technical secondary rows", () => {
    const result = buildMousePdpSpecifications(
      specification({
        sensor: "PixArt PAW3950",
        polling: 1000,
        dpi_max: 30_000,
        switches: "Huano Ice Berry Pink Dot",
        peso: 56,
        peso_tolerancia: 3,
        capacidad_bateria: 800,
        recubrimiento: "Ice-Feel Coating",
        forma: "simetrico",
        mcu: "Nordic 54L15",
        bateria: 100,
      }),
      parseProductPdpConfig({}),
      [variant(variantId, 100)]
    );
    expect(result.common.highlights.map(({ label }) => label)).toEqual(
      MOUSE_HIGHLIGHTS.map(({ label }) => label)
    );
    expect(result.common.highlights.map(({ formattedValue }) => formattedValue)).toEqual([
      "PixArt PAW3950",
      "1,000 Hz",
      "30,000 DPI",
      "Huano Ice Berry Pink Dot",
      "56 ± 3 g",
      "800 mAh",
      "Ice-Feel Coating",
      "Simétrica",
    ]);
    expect(result.common.weight).toBe("56 ± 3 g");
    expect(result.common.secondary).toContainEqual({
      key: "bateria",
      label: "Autonomía",
      formattedValue: "100 h",
    });
    expect(result.common.secondary).toContainEqual({
      key: "mcu",
      label: "MCU",
      formattedValue: "Nordic 54L15",
    });
    expect(result.variants).toEqual({});
  });

  it("reads unambiguous original values and keeps mixed variants in the full details", () => {
    const rows = [
      legacy("Peso", "2.4G / Bluetooth / Wired"),
      legacy("Peso", "54 ± 2 g"),
      legacy("Batería", "200 Hours Battery & Auto-Sleep"),
      legacy("Capacidad de batería", "400mAh Rechargeable Li-ion Battery"),
      legacy("DPI Range", "100–18,000 DPI"),
      legacy("Polling rate", "1000 Hz / Wired 1K + Wireless 8K"),
      legacy("Sensor", "PAW3395"),
      legacy("Switches", "undefined"),
    ];
    expect(mouseLegacyValues(rows)).toEqual({
      peso: 54,
      peso_tolerancia: 2,
      bateria: 200,
      capacidad_bateria: 400,
      dpi_max: 18_000,
      sensor: "PAW3395",
    });
    const result = buildMousePdpSpecifications(
      specification({}),
      parseProductPdpConfig({ specifications: rows }),
      []
    );
    expect(result.common.highlights.map(({ key }) => key)).toEqual([
      "sensor",
      "dpi_max",
      "peso",
      "capacidad_bateria",
    ]);
    expect(result.common.legacyDetails.map(({ label }) => label)).toEqual([
      "Autonomía",
      "Capacidad de batería",
      "DPI Range",
      "Polling rate",
    ]);
  });

  it("shows 56 ± 3 g consistently after correcting a historic weight of 59 g", () => {
    const rows = [legacy("Peso", "59 g"), legacy("Weight", "56 ± 2 g")];
    const config = parseProductPdpConfig({ specifications: rows });
    const result = buildMousePdpSpecifications(
      specification({ peso: 56, peso_tolerancia: 3 }),
      config,
      [variant(variantId, 59), variant(anotherId, 58)]
    );
    expect(result.common.weight).toBe("56 ± 3 g");
    expect(result.common.highlights).toEqual([
      { key: "peso", label: "Peso", formattedValue: "56 ± 3 g" },
    ]);
    expect(result.common.legacyDetails).toEqual([]);
    expect(result.variants).toEqual({});
    expect(config.specifications).toEqual(rows);
    const fallback = buildMousePdpSpecifications(
      specification({ peso: 0 }),
      parseProductPdpConfig({ specifications: [legacy("Peso", "59 g")] }),
      [variant(variantId, 58)]
    );
    expect(fallback.common.weight).toBe("59 g");
    expect(fallback.variants[variantId]).toBeUndefined();
  });

  it.each([
    ["peso", "Peso", "59 ± 3 g", 56, 62, "56 g", "62 g", "59 ± 3 g"],
    [
      "sensor",
      "Sensor",
      "PAW3311",
      "PixArt PAW3950",
      "PAW3395",
      "PixArt PAW3950",
      "PAW3395",
      "PAW3311",
    ],
    [
      "dpi_max",
      "DPI Range",
      "100–18,000 DPI",
      30_000,
      26_000,
      "30,000 DPI",
      "26,000 DPI",
      "18,000 DPI",
    ],
    ["polling", "Polling rate", "8 kHz", 1000, 2000, "1,000 Hz", "2,000 Hz", "8,000 Hz"],
    ["capacidad_bateria", "Batería", "800 mAh", 400, 500, "400 mAh", "500 mAh", "800 mAh"],
    ["bateria", "Batería", "200 Hours", 100, 150, "100 h", "150 h", "200 h"],
  ])(
    "applies valid variant, common, legacy and omission precedence for %s",
    (key, label, old, common, explicit, commonText, explicitText, legacyText) => {
      const rows = [legacy(label, old)];
      const config = parseProductPdpConfig({
        specifications: rows,
        mouseSpecSettings: {
          variants: { [variantId]: { [key]: explicit }, [anotherId]: { [key]: null } },
        },
      });
      const result = buildMousePdpSpecifications(specification({ [key]: common }), config, [
        variant(variantId, null),
        variant(anotherId, null),
      ]);
      const displays = (presentation: typeof result.common | undefined) =>
        [...(presentation?.highlights ?? []), ...(presentation?.secondary ?? [])].map(
          ({ formattedValue }) => formattedValue
        );
      expect(displays(result.common)).toEqual([commonText]);
      expect(displays(result.variants[variantId])).toEqual([explicitText]);
      expect(displays(result.variants[anotherId])).toEqual([]);
      expect(result.common.legacyDetails).toEqual([]);
      expect(result.variants[variantId]?.legacyDetails).toEqual([]);
      expect(result.variants[anotherId]?.legacyDetails).toEqual([]);

      const invalid = parseProductPdpConfig({
        ...config,
        mouseSpecSettings: { variants: { [variantId]: { [key]: "sin datos" } } },
      });
      const withCommon = buildMousePdpSpecifications(specification({ [key]: common }), invalid, [
        variant(variantId, null),
      ]);
      expect(withCommon.variants[variantId]).toBeUndefined();
      const withLegacy = buildMousePdpSpecifications(
        specification({ [key]: "sin datos" }),
        invalid,
        [variant(variantId, null)]
      );
      expect(displays(withLegacy.common)).toEqual([legacyText]);
      expect(withLegacy.variants[variantId]).toBeUndefined();
      expect(config.specifications).toEqual(rows);
    }
  );

  it("keeps only the complementary legacy details compatible with the selected variant", () => {
    const config = parseProductPdpConfig({
      specifications: [
        legacy("Sensor", "PAW-3950"),
        legacy("Optical sensor", "PAW3950 Optical Sensor"),
        legacy("DPI Range", "100–30,000 DPI"),
        legacy("DPI Range", "100–26,000 DPI"),
        legacy("Polling rate", "1 kHz"),
        legacy("Polling rate", "1,000 Hz (1 ms Response Time)"),
        legacy("Polling rate", "8,000 Hz (0.125 ms Response Time)"),
        legacy("Batería", "400mAh Rechargeable Li-ion Battery"),
        legacy("Batería", "800 mAh / 220 h"),
        legacy("Batería", "200 Hours Battery & Auto-Sleep"),
        legacy("Encoder", "TTC Gold"),
      ],
      mouseSpecSettings: {
        variants: { [variantId]: { dpi_max: 26_000, polling: 8000, capacidad_bateria: null } },
      },
    });
    const result = buildMousePdpSpecifications(
      specification({
        sensor: "PixArt PAW3950",
        dpi_max: 30_000,
        polling: 1000,
        capacidad_bateria: 400,
        bateria: 200,
      }),
      config,
      [variant(variantId, null)]
    );
    expect(result.common.legacyDetails.map(({ value }) => value)).toEqual([
      "PAW3950 Optical Sensor",
      "100–30,000 DPI",
      "1,000 Hz (1 ms Response Time)",
      "400mAh Rechargeable Li-ion Battery",
      "200 Hours Battery & Auto-Sleep",
      "TTC Gold",
    ]);
    expect(result.variants[variantId]?.legacyDetails.map(({ value }) => value)).toEqual([
      "PAW3950 Optical Sensor",
      "100–26,000 DPI",
      "8,000 Hz (0.125 ms Response Time)",
      "200 Hours Battery & Auto-Sleep",
      "TTC Gold",
    ]);
  });

  it("honors a common omission unless there is a valid override and honors omission of weight tolerance", () => {
    const config = parseProductPdpConfig({
      specifications: [legacy("Peso", "59 g"), legacy("Sensor", "PAW3311")],
      mouseSpecSettings: {
        omitted: ["sensor"],
        variants: {
          [variantId]: { sensor: "PAW3395", peso_tolerancia: null },
          [anotherId]: { sensor: "sin datos", peso: null },
        },
      },
    });
    const result = buildMousePdpSpecifications(
      specification({ peso: 56, peso_tolerancia: 3, sensor: "PAW3950" }),
      config,
      [variant(variantId, 59), variant(anotherId, 59)]
    );
    expect(result.common.highlights.map(({ formattedValue }) => formattedValue)).toEqual([
      "56 ± 3 g",
    ]);
    expect(
      result.variants[variantId]?.highlights.map(({ formattedValue }) => formattedValue)
    ).toEqual(["PAW3395", "56 g"]);
    expect(result.variants[anotherId]?.highlights).toEqual([]);
    expect(result.variants[anotherId]?.legacyDetails).toEqual([]);
  });

  it("resolves explicit values and omissions per variant and keeps the stored common data", () => {
    const original = {
      sensor: "PAW3311",
      polling: 1000,
      peso: 56,
      peso_tolerancia: 3,
      capacidad_bateria: 800,
    };
    const result = buildMousePdpSpecifications(
      specification(original),
      parseProductPdpConfig({
        specifications: [legacy("Recubrimiento", "Nano Coating")],
        mouseSpecSettings: {
          omitted: ["recubrimiento"],
          variants: {
            [variantId]: { sensor: "PAW3395", polling: 8000, peso: 62, capacidad_bateria: null },
          },
        },
      }),
      [variant(variantId, 100), variant(anotherId, 100)]
    );
    expect(result.variants[variantId]?.weight).toBe("62 g");
    expect(result.variants[variantId]?.highlights.map((row) => row.formattedValue)).toEqual([
      "PAW3395",
      "8,000 Hz",
      "62 g",
    ]);
    expect(result.common.weight).toBe("56 ± 3 g");
    expect(result.common.highlights.map((row) => row.formattedValue)).toEqual([
      "PAW3311",
      "1,000 Hz",
      "56 ± 3 g",
      "800 mAh",
    ]);
    expect(result.variants[anotherId]).toBeUndefined();
    expect(original.capacidad_bateria).toBe(800);
  });

  it("keeps the historic battery filter in hours and adds a separate capacity field", () => {
    const fields = mouseSpecificationFields([
      {
        key: "bateria",
        label: "Batería",
        unit: "h",
        dataType: "number",
        filterable: true,
        filterKind: "NUMBER_RANGE",
        publicParam: "bateria",
        displayOrder: 5,
      },
    ]);
    expect(fields.find((field) => field.key === "bateria")).toMatchObject({
      label: "Autonomía",
      unit: "h",
      filterable: true,
      publicParam: "bateria",
    });
    expect(fields.find((field) => field.key === "capacidad_bateria")).toMatchObject({
      unit: "mAh",
      filterable: false,
    });
    const result = buildMousePdpSpecifications(
      specification({ bateria: 150, dpi_max: 0 }),
      parseProductPdpConfig({}),
      []
    );
    expect(result.common.highlights).toEqual([]);
    expect(result.common.secondary.map((row) => row.formattedValue)).toEqual(["150 h"]);
  });
});
