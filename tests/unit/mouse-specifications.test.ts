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
    expect(result.details.specifications.map(({ label }) => label)).toEqual([
      "Autonomía",
      "Capacidad de batería",
      "DPI Range",
      "Polling rate",
    ]);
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
