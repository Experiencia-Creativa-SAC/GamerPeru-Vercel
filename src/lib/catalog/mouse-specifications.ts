import { z } from "zod";
import type { ValidatedSpecificationField } from "@/lib/discovery-filters/types";

export const MOUSE_SPEC_CATEGORY = "mouses";

export const MOUSE_HIGHLIGHTS = [
  { key: "sensor", label: "Sensor" },
  { key: "polling", label: "Polling rate" },
  { key: "dpi_max", label: "DPI máximo" },
  { key: "switches", label: "Switches" },
  { key: "peso", label: "Peso" },
  { key: "capacidad_bateria", label: "Batería" },
  { key: "recubrimiento", label: "Recubrimiento" },
  { key: "forma", label: "Forma" },
] as const;
type MouseHighlightKey = (typeof MOUSE_HIGHLIGHTS)[number]["key"];

const additionalFields = [
  { key: "sensor", label: "Sensor", dataType: "string" },
  { key: "polling", label: "Polling rate", dataType: "number", unit: "Hz", min: 1, step: 1 },
  { key: "dpi_max", label: "DPI máximo", dataType: "number", unit: "DPI", min: 1, step: 1 },
  { key: "switches", label: "Switches", dataType: "string" },
  { key: "peso", label: "Peso", dataType: "number", unit: "g", min: 1, step: 0.1 },
  {
    key: "capacidad_bateria",
    label: "Batería",
    dataType: "number",
    unit: "mAh",
    min: 1,
    step: 1,
  },
  { key: "recubrimiento", label: "Recubrimiento", dataType: "string" },
  { key: "forma", label: "Forma", dataType: "string" },
  { key: "peso_tolerancia", label: "Tolerancia del peso", dataType: "number", unit: "g", min: 0 },
  { key: "mcu", label: "MCU", dataType: "string" },
  { key: "bateria", label: "Autonomía", dataType: "number", unit: "h", min: 0, step: 1 },
  { key: "encoder", label: "Encoder", dataType: "string" },
  { key: "conectividad", label: "Conectividad", dataType: "string" },
  { key: "dimensiones", label: "Dimensiones", dataType: "string" },
  { key: "ips", label: "Velocidad de seguimiento", dataType: "number", unit: "IPS", min: 1 },
  { key: "aceleracion", label: "Aceleración", dataType: "number", unit: "G", min: 1 },
  { key: "lod", label: "Distancia de levantamiento (LOD)", dataType: "string" },
  { key: "software", label: "Compatibilidad de software", dataType: "string" },
  { key: "accesorios", label: "Accesorios incluidos", dataType: "string" },
] as const;

export function mouseSpecificationFields(
  fields: ReadonlyArray<ValidatedSpecificationField> = []
): ValidatedSpecificationField[] {
  const existing = new Map(fields.map((field) => [field.key, field]));
  for (const [index, field] of additionalFields.entries()) {
    if (!existing.has(field.key)) {
      existing.set(field.key, {
        ...field,
        filterable: false,
        filterKind: "ENUM_MULTI",
        publicParam: field.key,
        displayOrder: fields.length + index,
      });
    }
  }
  const remaining = [...existing.values()].filter(
    (field) => !MOUSE_HIGHLIGHTS.some(({ key }) => key === field.key)
  );
  return [
    ...MOUSE_HIGHLIGHTS.map(({ key, label }) => ({ ...existing.get(key)!, label })),
    ...remaining.map((field) =>
      field.key === "bateria" && field.unit === "h" ? { ...field, label: "Autonomía" } : field
    ),
  ];
}

export const mouseSpecSettingsSchema = z.object({
  omitted: z
    .array(
      z.custom<MouseHighlightKey>((value) => MOUSE_HIGHLIGHTS.some(({ key }) => key === value))
    )
    .max(MOUSE_HIGHLIGHTS.length)
    .default([]),
  variants: z
    .record(
      z.string().uuid(),
      z.record(
        z.string().max(40),
        z.union([z.string().trim().max(300), z.number().finite(), z.boolean(), z.null()])
      )
    )
    .refine((variants) => Object.keys(variants).length <= 100, "Hay demasiadas variantes.")
    .default({}),
});

export type MouseSpecSettings = z.infer<typeof mouseSpecSettingsSchema>;
export const EMPTY_MOUSE_SPEC_SETTINGS: MouseSpecSettings = { omitted: [], variants: {} };

export interface MouseLegacyRow {
  label: string;
  value: string;
  note: string;
}

const aliases: Record<string, string> = {
  sensor: "sensor",
  "sensor optico": "sensor",
  "optical sensor": "sensor",
  "new-gen flagship sensor": "sensor",
  "polling rate": "polling",
  "max polling rate": "polling",
  "tasa de sondeo": "polling",
  dpi: "dpi_max",
  "dpi maximo": "dpi_max",
  "dpi range": "dpi_max",
  "rango de dpi": "dpi_max",
  switches: "switches",
  "main switches": "switches",
  "micro switch": "switches",
  peso: "peso",
  weight: "peso",
  "peso neto": "peso",
  "net weight": "peso",
  bateria: "capacidad_bateria",
  "battery capacity": "capacidad_bateria",
  "capacidad de bateria": "capacidad_bateria",
  recubrimiento: "recubrimiento",
  "surface coating": "recubrimiento",
  forma: "forma",
  shape: "forma",
  autonomia: "bateria",
  "battery life": "bateria",
};

const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toLowerCase();

export function comparableMouseSpec(key: string, value: string | number): string {
  const normalized = fold(String(value)).replace(/\s+/g, " ");
  return key === "sensor"
    ? normalized.replace(/^pixart\s+/, "").replace(/^(pa[wmt]|pmw)[ -](?=\d)/, "$1")
    : normalized;
}

export function mouseSpecLabelKey(label: string): string | undefined {
  const normalized = fold(label);
  return Object.hasOwn(aliases, normalized) ? aliases[normalized] : undefined;
}

export function validMouseSpecText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed &&
    !/^(?:n\/?[ad]|null|undefined|nan|none|no disponible|no aplica|sin datos?|sin informacion|sin especificar|desconocid[oa]|por confirmar|por definir|no especificad[oa]|[-—–/]+)$/i.test(
      fold(trimmed)
    )
    ? trimmed
    : null;
}

const integer = "(?:\\d{1,3}(?:,\\d{3})+|\\d+)";
const quantity = (value: string) => Number(value.replaceAll(",", ""));
const pollingPattern = new RegExp(
  `^(${integer}(?:\\.\\d+)?)[ ]*(k?hz)(\\s*\\(\\d+(?:\\.\\d+)?\\s*ms(?: response time)?\\))?$`,
  "i"
);
const dpiPattern = new RegExp(
  `^(${integer}\\s*[-–—]\\s*)?(${integer})\\s*(?:dpi)?(\\s*\\(\\d+\\s*dpi steps?\\))?$`,
  "i"
);
const capacityPattern = new RegExp(
  `^(${integer})\\s*mAh(\\s+(?:Rechargeable )?Li-ion Battery)?$`,
  "i"
);
const hoursPattern = new RegExp(
  `^(${integer})\\s*(?:h|hours?|horas?)(?:\\s+battery)?(\\s*&\\s*auto-sleep)?$`,
  "i"
);
const weightPattern = /^(\d+(?:[.,]\d+)?)(?:\s*(?:±|\+\/-)\s*(\d+(?:[.,]\d+)?))?\s*g$/i;
const mixedConnectivity = /wireless|wired|bluetooth|conectividad|inalámbric|cablead|usb/i;

export function hasMouseBatteryHours(value: string): boolean {
  return /\d\s*(?:h|hours?|horas?)\b/i.test(value);
}

export function mouseLegacyKey(row: MouseLegacyRow): string | undefined {
  const key = mouseSpecLabelKey(row.label);
  if (key === "capacidad_bateria" && hasMouseBatteryHours(row.value) && !/mAh/i.test(row.value))
    return "bateria";
  return key;
}

export function invalidMouseLegacyWeight(value: string): boolean {
  return mixedConnectivity.test(value) || !/\d\s*g\b/i.test(value);
}

function shape(value: string): string | null {
  if (
    /^(?:simetrico|simetrica|symmetrical|ambidiestro|ambidextrous)(?: \((?:ambidiestro|ambidextrous)\))?$/.test(
      fold(value)
    )
  )
    return "simetrico";
  if (/^(?:ergonomico|ergonomica|ergonomic)(?: \(right-hand\))?$/.test(fold(value)))
    return "ergonomico";
  return null;
}

type LegacyValue = { value: string | number; tolerance?: number; complementary?: boolean };

export function parseMouseLegacyValue(key: string, value: string): LegacyValue | null {
  if (key === "peso") {
    const match = value.match(weightPattern);
    if (match?.[1]) {
      const grams = Number(match[1].replace(",", "."));
      return grams > 0
        ? { value: grams, ...(match[2] && { tolerance: Number(match[2].replace(",", ".")) }) }
        : null;
    }
    return null;
  }
  const numeric =
    key === "polling"
      ? pollingPattern
      : key === "dpi_max"
        ? dpiPattern
        : key === "capacidad_bateria"
          ? capacityPattern
          : key === "bateria"
            ? hoursPattern
            : null;
  if (numeric) {
    const match = value.match(numeric);
    if (!match) return null;
    const amount = key === "dpi_max" ? match[2] : match[1];
    if (!amount) return null;
    const result = quantity(amount) * (key === "polling" && /^k/i.test(match[2] ?? "") ? 1000 : 1);
    if (!Number.isSafeInteger(result) || result <= 0) return null;
    const complementary = key === "dpi_max" ? (match[1] ?? match[3]) : match.at(-1);
    return { value: result, complementary: Boolean(complementary) };
  }
  if (key === "forma") {
    const canonical = shape(value);
    return canonical ? { value: canonical } : null;
  }
  // Supplier rows may contain multi-model summaries. Only promote short, single technical values.
  if (/[\/;]|\d\s*(?:dpi|hz|mAh)\b/i.test(value) || value.length > 85) return null;
  if (key === "sensor") {
    const model = value.replace(/\s+(?:(?:optical|óptico)\s+sensor|sensor(?:\s+óptico)?)$/i, "");
    if (
      !/^(?:(?:PixArt|Razer|Logitech)\s+)?(?:PA[WMT]|PMW)[ -]?\d{4}[\w +.-]*$|^(?:HERO|Focus|TrueMove)\b[\w +.-]+$/i.test(
        model
      )
    ) {
      return null;
    }
    return { value: model, complementary: model !== value };
  }
  return { value };
}

export function mouseLegacyValues(
  rows: readonly MouseLegacyRow[]
): Record<string, string | number> {
  const candidates = new Map<string, Array<LegacyValue | null>>();
  for (const row of rows) {
    const key = mouseLegacyKey(row);
    const value = validMouseSpecText(row.value);
    if (!key || !value || (key === "peso" && invalidMouseLegacyWeight(value))) continue;
    const values = candidates.get(key) ?? [];
    values.push(parseMouseLegacyValue(key, value));
    candidates.set(key, values);
  }
  const output: Record<string, string | number> = {};
  for (const [key, values] of candidates) {
    const first = values[0];
    if (
      !first ||
      !values.every(
        (value) =>
          value &&
          comparableMouseSpec(key, value.value) === comparableMouseSpec(key, first.value) &&
          value.tolerance === first.tolerance
      )
    )
      continue;
    output[key] = first.value;
    if (first.tolerance !== undefined) output.peso_tolerancia = first.tolerance;
  }
  return output;
}

export function formatMouseSpec(
  field: ValidatedSpecificationField,
  rawValue: unknown
): string | null {
  if (field.dataType === "number") {
    if (
      typeof rawValue !== "number" ||
      !Number.isFinite(rawValue) ||
      rawValue < (field.min ?? 0) ||
      (field.max !== undefined && rawValue > field.max)
    )
      return null;
    const value = rawValue.toLocaleString("en-US", { maximumFractionDigits: 5 });
    return field.unit ? `${value} ${field.unit}` : value;
  }
  if (field.dataType === "boolean")
    return typeof rawValue === "boolean" ? (rawValue ? "Sí" : "No") : null;
  const text = validMouseSpecText(rawValue);
  if (!text) return null;
  if (field.key === "sensor") {
    const sensor = text.match(/^(?:(PixArt)\s+)?(PAW|PMW|PAT)[ -]?(\d{4})([\w +.-]*)$/i);
    if (sensor)
      return `${sensor[1] ? "PixArt " : ""}${sensor[2]?.toUpperCase()}${sensor[3]}${sensor[4] ?? ""}`;
  }
  if (field.key === "forma") {
    const canonical = shape(text);
    if (canonical) return canonical === "simetrico" ? "Simétrica" : "Ergonómica";
  }
  if (field.dataType === "enum" && field.options?.length) {
    return validMouseSpecText(field.options.find(({ value }) => value === text)?.label);
  }
  return text;
}
