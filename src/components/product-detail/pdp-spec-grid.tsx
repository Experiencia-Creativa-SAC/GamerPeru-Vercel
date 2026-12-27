import React from "react";
import {
  Activity,
  Wifi,
  Mouse,
  BatteryCharging,
  CircleDot,
  Cpu,
  Crosshair,
  Headphones,
  Gauge,
  Keyboard,
  Layers,
  Maximize2,
  Package,
  Square,
  MousePointerClick,
  Ruler,
  Radar,
  Scale,
  type LucideIcon,
} from "lucide-react";
import { Icon } from "@/components/ui";
import type { FormattedSpecRow } from "./hardware-specifications";
import styles from "./pdp-spec-grid.module.css";

// Matched against "key label" in order; the first hit picks the icon.
const SPEC_ICON_RULES: ReadonlyArray<[RegExp, LucideIcon]> = [
  [/audio|driver|impedan/i, Headphones],
  [/formato|layout/i, Keyboard],
  [/superficie|surface/i, Square],
  [/accessory|accesorio/i, Package],
  [/tama|size/i, Maximize2],
  [/material/i, Layers],
  [/mcu|chip|procesador/i, Cpu],
  [/polling|hz|frecuencia/i, Crosshair],
  [/switch/i, MousePointerClick],
  [/bater|battery/i, BatteryCharging],
  [/peso|weight/i, Scale],
  [/sensor/i, Radar],
  [/dpi|cpi/i, Crosshair],
  [/forma|shape/i, Mouse],
  [/conex|connection|connectivity|inal.mbr/i, Wifi],
  [/largo|ancho|alto|length|width|height|dimens/i, Ruler],
];
const MOUSE_SPEC_ICONS: Record<string, LucideIcon> = {
  sensor: Radar,
  polling: Activity,
  dpi_max: Gauge,
  switches: MousePointerClick,
  peso: Scale,
  capacidad_bateria: BatteryCharging,
  recubrimiento: Layers,
  forma: Mouse,
};

function iconFor(row: FormattedSpecRow): LucideIcon {
  const haystack = `${row.key} ${row.label}`;
  return SPEC_ICON_RULES.find(([pattern]) => pattern.test(haystack))?.[1] ?? CircleDot;
}

/** Rows the highlights box shows; the accordions below skip them instead of repeating them. */
export const PDP_SPEC_GRID_LIMIT = 8;

export interface PdpSpecGridProps {
  rows: FormattedSpecRow[];
  /** Highlights shown in the grid; the full list lives in the specifications accordion. */
  limit?: number;
  mouse?: boolean;
}

/** Two-column highlights box: gray icon + label + value per cell. */
export function PdpSpecGrid({
  rows,
  limit = PDP_SPEC_GRID_LIMIT,
  mouse = false,
}: PdpSpecGridProps) {
  if (rows.length === 0) return null;

  return (
    <dl
      className={mouse ? `${styles.specGrid} ${styles.mouseGrid}` : styles.specGrid}
      data-testid="pdp-spec-grid"
    >
      {rows.slice(0, limit).map((row) => (
        <div key={row.key} className={styles.specCell}>
          <dt className={styles.specLabel}>
            <Icon
              icon={(mouse ? MOUSE_SPEC_ICONS[row.key] : undefined) ?? iconFor(row)}
              size="md"
              className={styles.specIcon}
              aria-hidden="true"
            />
            <span data-clarity-unmask="true">{row.label}</span>
          </dt>
          <dd className={styles.specValue} data-clarity-unmask="true">
            {row.formattedValue}
          </dd>
        </div>
      ))}
    </dl>
  );
}
