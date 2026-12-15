import type { FormattedSpecRow } from "@/components/product-detail/hardware-specifications";
import type { ProductSpecificationDetail, ProductVariantDetail } from "./product-detail-types";
import type { ProductPdpConfig, TechnicalDetailsConfig } from "./product-pdp-config";
import {
  MOUSE_HIGHLIGHTS,
  comparableMouseSpec,
  formatMouseSpec,
  hasMouseBatteryHours,
  invalidMouseLegacyWeight,
  mouseLegacyKey,
  mouseLegacyValues,
  mouseSpecificationFields,
  parseMouseLegacyValue,
  validMouseSpecText,
  type MouseLegacyRow,
} from "./mouse-specifications";

interface MouseSpecPresentation {
  highlights: FormattedSpecRow[];
  secondary: FormattedSpecRow[];
  weight: string | null;
  legacyDetails: MouseLegacyRow[];
}

export interface MousePdpSpecifications {
  common: MouseSpecPresentation;
  variants: Record<string, MouseSpecPresentation>;
  details: Omit<TechnicalDetailsConfig, "specifications">;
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
  const fieldsByKey = new Map(fields.map((field) => [field.key, field]));
  const keysByLabel = new Map(fields.map(({ key, label }) => [label.toLowerCase(), key]));
  const toleranceField = fieldsByKey.get("peso_tolerancia")!;
  const legacyGroups = new Map<string, { key?: string; rows: MouseLegacyRow[] }>();
  for (const row of config.specifications) {
    const label = validMouseSpecText(row.label);
    const value = validMouseSpecText(row.value);
    if (!label || !value) continue;
    const labelKey = label.toLowerCase();
    const key = mouseLegacyKey(row) ?? keysByLabel.get(labelKey);
    if (key === "peso" && invalidMouseLegacyWeight(value)) continue;
    const group = key ?? labelKey;
    const entry = legacyGroups.get(group) ?? { key, rows: [] };
    if (!entry.rows.some((existing) => existing.value.toLowerCase() === value.toLowerCase())) {
      entry.rows.push({ ...row, label: key === "bateria" ? "Autonomía" : label, value });
    }
    legacyGroups.set(group, entry);
  }

  function present(variant?: ProductVariantDetail): MouseSpecPresentation {
    const overrides = settings?.variants[variant?.id ?? ""] ?? {};
    const rows = new Map<string, FormattedSpecRow>();
    const omitted = new Set<string>();
    for (const field of fields) {
      const key = field.key;
      if (key === "peso_tolerancia") continue;
      const override = formatMouseSpec(field, overrides[key]);
      if (
        overrides[key] === null ||
        (!override && settings?.omitted.some((entry) => entry === key))
      ) {
        omitted.add(key);
        continue;
      }
      const common = formatMouseSpec(field, stored[key]);
      // The logistics weight is a fallback when the technical sheet has no weight.
      const recordedWeight = key === "peso" ? formatMouseSpec(field, variant?.weightGrams) : null;
      const legacyValue = formatMouseSpec(field, legacy[key]);
      let value = override ?? common ?? legacyValue ?? recordedWeight;
      if (!value) continue;
      if (key === "peso") {
        const variantTolerance = overrides.peso_tolerancia;
        let tolerance: unknown;
        if (variantTolerance !== null) {
          if (override || common) {
            tolerance = formatMouseSpec(toleranceField, variantTolerance)
              ? variantTolerance
              : override
                ? undefined
                : stored.peso_tolerancia;
          } else if (legacyValue) {
            tolerance = legacy.peso_tolerancia;
          }
        }
        if (
          typeof tolerance === "number" &&
          tolerance > 0 &&
          formatMouseSpec(toleranceField, tolerance)
        ) {
          value = `${value.replace(/ g$/, "")} ± ${tolerance.toLocaleString("en-US")} g`;
        }
      }
      const alternative =
        ["sensor", "switches", "recubrimiento"].includes(key) && /\s\/\s/.test(value);
      rows.set(key, {
        key: alternative ? `${key}_variantes` : key,
        label: field.label,
        formattedValue: value,
      });
    }

    const legacyDetails: MouseLegacyRow[] = [];
    for (const { key, rows: legacyRows } of legacyGroups.values()) {
      if (!key) {
        legacyDetails.push(...legacyRows);
        continue;
      }
      if (
        omitted.has(key) ||
        (key === "peso_tolerancia" && (omitted.has("peso") || rows.has("peso")))
      )
        continue;
      const current = rows.get(key);
      const field = fieldsByKey.get(key);
      const compatible = legacyRows.filter(({ value }) => {
        // A combined battery row can also make a conflicting or omitted claim about autonomy.
        if (
          key === "capacidad_bateria" &&
          hasMouseBatteryHours(value) &&
          (omitted.has("bateria") || rows.has("bateria"))
        )
          return false;
        if (!current) return true;
        const parsed = parseMouseLegacyValue(key, value);
        if (!parsed?.complementary || !field) return false;
        const formatted = formatMouseSpec(field, parsed.value);
        return (
          formatted !== null &&
          comparableMouseSpec(key, formatted) === comparableMouseSpec(key, current.formattedValue)
        );
      });
      // Multiple distinct supplier details can disagree even when their primary value matches.
      if (compatible.length === 1 && compatible[0]) legacyDetails.push(compatible[0]);
    }

    return {
      highlights: MOUSE_HIGHLIGHTS.flatMap(({ key }) => {
        const row = rows.get(key);
        return row?.key === key ? [row] : [];
      }),
      secondary: [...rows.values()].filter(
        (row) => !MOUSE_HIGHLIGHTS.some(({ key }) => key === row.key)
      ),
      weight: rows.get("peso")?.formattedValue ?? null,
      legacyDetails,
    };
  }

  const common = present();
  const byVariant: MousePdpSpecifications["variants"] = {};
  for (const variant of variants) {
    if (variant.weightGrams === null && !settings?.variants[variant.id]) continue;
    const result = present(variant);
    if (JSON.stringify(result) !== JSON.stringify(common)) byVariant[variant.id] = result;
  }

  return {
    common,
    variants: byVariant,
    details: {
      specificationsEnabled: config.specificationsEnabled,
      dimensionsEnabled: config.dimensionsEnabled,
      sizeGuide: config.sizeGuide,
      packageContents: config.packageContents,
    },
  };
}
