import type { FormattedSpecRow } from "@/components/product-detail/hardware-specifications";
import type { ProductSpecificationDetail, ProductVariantDetail } from "./product-detail-types";
import type { ProductPdpConfig, TechnicalDetailsConfig } from "./product-pdp-config";
import {
  MOUSE_HIGHLIGHTS,
  formatMouseSpec,
  invalidMouseLegacyWeight,
  mouseLegacyKey,
  mouseLegacyValues,
  mouseSpecificationFields,
  validMouseSpecText,
} from "./mouse-specifications";

interface MouseSpecPresentation {
  highlights: FormattedSpecRow[];
  secondary: FormattedSpecRow[];
  weight: string | null;
  overriddenKeys: string[];
}

export interface MousePdpSpecifications {
  common: MouseSpecPresentation;
  variants: Record<string, MouseSpecPresentation>;
  details: TechnicalDetailsConfig;
}

export function buildMousePdpSpecifications(
  specifications: Pick<ProductSpecificationDetail, "schema" | "specValues"> | null,
  config: ProductPdpConfig,
  variants: readonly ProductVariantDetail[]
): MousePdpSpecifications {
  const fields = mouseSpecificationFields(specifications?.schema.fieldDefinitions);
  const stored = specifications?.specValues ?? {};
  const legacy = mouseLegacyValues(config.specifications);
  const settings = config.mouseSpecSettings;
  const distinctWeights =
    new Set(variants.map(({ weightGrams }) => weightGrams).filter((weight) => weight !== null))
      .size > 1;

  function present(variant?: ProductVariantDetail): MouseSpecPresentation {
    const overrides = settings?.variants[variant?.id ?? ""] ?? {};
    const rows = new Map<string, FormattedSpecRow>();
    for (const field of fields) {
      const key = field.key;
      if (key === "peso_tolerancia") continue;
      const hasOverride = Object.hasOwn(overrides, key);
      if (!hasOverride && settings?.omitted.some((entry) => entry === key)) continue;
      const raw = hasOverride ? overrides[key] : stored[key];
      const formatted = formatMouseSpec(field, raw);
      let value = formatted ?? (!hasOverride ? formatMouseSpec(field, legacy[key]) : null);
      if (key === "peso") {
        const grams = variant?.weightGrams;
        const variantWeight = !hasOverride && (distinctWeights || !value) && grams != null;
        if (variantWeight) value = formatMouseSpec(field, grams) ?? value;
        const tolerance = hasOverride
          ? overrides.peso_tolerancia
          : variantWeight
            ? undefined
            : formatted
              ? (overrides.peso_tolerancia ??
                stored.peso_tolerancia ??
                (stored.peso === legacy.peso ? legacy.peso_tolerancia : undefined))
              : (overrides.peso_tolerancia ?? legacy.peso_tolerancia);
        if (value && typeof tolerance === "number" && Number.isFinite(tolerance) && tolerance > 0) {
          value = `${value.replace(/ g$/, "")} ± ${tolerance.toLocaleString("en-US")} g`;
        }
      }
      if (!value) continue;
      const highlight = MOUSE_HIGHLIGHTS.some((spec) => spec.key === key);
      if (
        highlight &&
        ["sensor", "switches", "recubrimiento"].includes(key) &&
        /\s\/\s/.test(value)
      ) {
        if (!hasOverride)
          rows.set(`${key}_variantes`, {
            key: `${key}_variantes`,
            label: field.label,
            formattedValue: value,
          });
        continue;
      }
      rows.set(key, { key, label: field.label, formattedValue: value });
    }

    return {
      highlights: MOUSE_HIGHLIGHTS.flatMap(({ key }) => {
        const row = rows.get(key);
        return row ? [row] : [];
      }),
      secondary: [...rows.values()].filter(
        (row) => !MOUSE_HIGHLIGHTS.some(({ key }) => key === row.key)
      ),
      weight: rows.get("peso")?.formattedValue ?? null,
      overriddenKeys: Object.keys(overrides),
    };
  }

  const common = present();
  const byVariant: MousePdpSpecifications["variants"] = {};
  for (const variant of variants) {
    if (variant.weightGrams === null && !settings?.variants[variant.id]) continue;
    const result = present(variant);
    if (JSON.stringify(result) !== JSON.stringify(common)) byVariant[variant.id] = result;
  }

  const seen = new Set<string>();
  const extras = config.specifications.flatMap((row) => {
    const label = validMouseSpecText(row.label);
    const value = validMouseSpecText(row.value);
    if (!label || !value) return [];
    const key = mouseLegacyKey(row);
    // A legacy weight row describing connectivity is not a technical weight.
    if (key === "peso" && invalidMouseLegacyWeight(value)) return [];
    const normalized = mouseLegacyValues([row]);
    // Keep qualifiers such as native DPI range and battery chemistry in the full sheet.
    if (key && normalized[key] !== undefined && normalized[key] === legacy[key]) {
      const existing = [...common.highlights, ...common.secondary].find((item) => item.key === key);
      const comparable = (text: string) => text.toLowerCase().replace(/[\s,]/g, "");
      if (existing && comparable(existing.formattedValue) === comparable(value)) return [];
    }
    if (key && settings?.omitted.some((entry) => entry === key)) return [];
    const identity = `${label.toLowerCase()}\n${value.toLowerCase()}\n${row.note}`;
    if (seen.has(identity)) return [];
    seen.add(identity);
    return [{ ...row, label: key === "bateria" ? "Autonomía" : label, value }];
  });
  return {
    common,
    variants: byVariant,
    details: {
      specifications: extras,
      specificationsEnabled: config.specificationsEnabled,
      dimensionsEnabled: config.dimensionsEnabled,
      sizeGuide: config.sizeGuide,
      packageContents: config.packageContents,
    },
  };
}
