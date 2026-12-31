import { Bike, CalendarDays, MapPin, Package } from "lucide-react";
import { SHIPPING_PATH } from "@/content/legal/shipping";
import type {
  DeliveryPresentationOption,
  PublicDeliveryMode,
} from "@/lib/checkout/delivery-presentation";
import { formatCurrency } from "@/lib/utils/currency";
import styles from "./pdp-delivery-options.module.css";

const icons = { bike: Bike, calendar: CalendarDays, package: Package, pin: MapPin };

function costLabel(cost: DeliveryPresentationOption["cost"]) {
  if (cost.type === "carrier") return "Pago directo al transportista";
  if (cost.type === "coordinate") return "Costo por coordinar";
  return cost.cents === 0 ? "Gratis" : "Costo fijo: " + formatCurrency(cost.cents);
}

export function PdpDeliveryOptions({
  options,
  selected,
  onSelect,
}: {
  options: DeliveryPresentationOption[];
  selected: PublicDeliveryMode;
  onSelect: (mode: PublicDeliveryMode) => void;
}) {
  return (
    <section aria-label="Envíos y entregas" className={styles.section}>
      <details>
        <summary>
          <strong>Envíos y entregas</strong>
          <span>{options.find((option) => option.mode === selected)?.name}</span>
        </summary>
        <fieldset className={styles.choices}>
          <legend>
            Modalidad para tu compra por WhatsApp ·{" "}
            <a href={SHIPPING_PATH} style={{ textDecoration: "underline" }}>
              Política de envíos
            </a>
          </legend>
          {options.map(
            ({
              mode,
              name,
              description,
              instructions,
              coverage,
              estimate,
              conditions,
              recommended,
              cost,
              icon,
            }) => {
              const DeliveryIcon = icons[icon];
              return (
                <div key={mode} className={styles.option}>
                  <label className={styles.label}>
                    <input
                      type="radio"
                      name="pdp-delivery"
                      checked={mode === selected}
                      onChange={() => onSelect(mode)}
                    />
                    <DeliveryIcon size={18} aria-hidden="true" />
                    <span>
                      <strong>{name}</strong>
                      <small>{costLabel(cost)}</small>
                    </span>
                    {recommended && <small className={styles.recommended}>Recomendada</small>}
                  </label>
                  <details className={styles.info}>
                    <summary>Información sobre {name}</summary>
                    {description && <p>{description}</p>}
                    {coverage && (
                      <p>
                        <strong>Cobertura</strong> {coverage}
                      </p>
                    )}
                    {estimate && (
                      <p>
                        <strong>Tiempo estimado</strong> {estimate}
                      </p>
                    )}
                    {instructions && <p className={styles.instructions}>{instructions}</p>}
                    {conditions && <p>{conditions}</p>}
                  </details>
                </div>
              );
            }
          )}
        </fieldset>
      </details>
    </section>
  );
}
