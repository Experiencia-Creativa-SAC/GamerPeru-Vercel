"use client";

import { useState, useTransition, type FormEvent } from "react";
import { saveDeliveryPresentation } from "@/lib/checkout/admin-delivery-presentation-actions";
import {
  DELIVERY_ICONS,
  type DeliveryPresentationOption,
} from "@/lib/checkout/delivery-presentation";
import styles from "./delivery-presentation-editor.module.css";

const iconLabels = {
  bike: "Motorizado",
  calendar: "Calendario",
  package: "Paquete",
  pin: "Ubicación",
};

export function DeliveryPresentationEditor({ option }: { option: DeliveryPresentationOption }) {
  const [name, setName] = useState(option.name);
  const [costType, setCostType] = useState(option.cost.type);
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const field = (key: string) => String(form.get(key) ?? "");
    const fixed = field("fixed");
    const cents = /^\d{1,5}([.,]\d{1,2})?$/.test(fixed)
      ? Math.round(Number(fixed.replace(",", ".")) * 100)
      : NaN;
    if (costType === "fixed" && !Number.isFinite(cents)) {
      setMessage("Ingresa un costo fijo válido en soles.");
      return;
    }
    setMessage("");
    startTransition(async () => {
      try {
        const result = await saveDeliveryPresentation(option.mode, {
          name: field("name"),
          description: field("description"),
          instructions: field("instructions"),
          coverage: field("coverage"),
          estimate: field("estimate"),
          conditions: field("conditions"),
          icon: field("icon"),
          order: Number(field("order")),
          cost: costType === "fixed" ? { type: costType, cents } : { type: costType },
          active: form.has("active"),
          recommended: form.has("recommended"),
        });
        if (result.ok) setName(field("name").trim());
        setMessage(result.message);
      } catch {
        setMessage("No se pudo guardar la modalidad. Vuelve a intentarlo.");
      }
    });
  }

  return (
    <details className={styles.card} data-testid={"delivery-mode-" + option.mode}>
      <summary>{name}</summary>
      <form onSubmit={save}>
        <fieldset className={styles.fields} disabled={pending}>
          <legend>Información pública</legend>
          <label>
            Nombre
            <input name="name" defaultValue={option.name} maxLength={100} required />
          </label>
          <label>
            Orden de visualización
            <input
              name="order"
              type="number"
              min={1}
              max={99}
              defaultValue={option.order}
              required
            />
          </label>
          <label>
            Descripción breve
            <textarea
              name="description"
              defaultValue={option.description}
              maxLength={280}
              rows={2}
            />
          </label>
          <label>
            Cobertura
            <input name="coverage" defaultValue={option.coverage} maxLength={250} />
          </label>
          <label>
            Tiempo estimado de entrega
            <input name="estimate" defaultValue={option.estimate} maxLength={120} />
          </label>
          <label>
            Icono
            <select name="icon" defaultValue={option.icon}>
              {DELIVERY_ICONS.map((icon) => (
                <option key={icon} value={icon}>
                  {iconLabels[icon]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Costo para coordinar por WhatsApp
            <select
              name="costType"
              value={costType}
              onChange={(event) => setCostType(event.target.value as typeof costType)}
            >
              <option value="fixed">Costo fijo</option>
              <option value="coordinate">Por coordinar</option>
              <option value="carrier">Pago directo al transportista</option>
            </select>
          </label>
          {costType === "fixed" && (
            <label>
              Costo fijo (S/)
              <input
                name="fixed"
                inputMode="decimal"
                defaultValue={
                  option.cost.type === "fixed" ? (option.cost.cents / 100).toFixed(2) : ""
                }
                required
              />
            </label>
          )}
          <label className={styles.wide}>
            Instrucciones para el cliente
            <textarea
              name="instructions"
              defaultValue={option.instructions}
              maxLength={2000}
              rows={4}
            />
          </label>
          <label className={styles.wide}>
            Condiciones adicionales
            <textarea name="conditions" defaultValue={option.conditions} maxLength={500} rows={2} />
          </label>
          <div className={styles.controls}>
            <label>
              <input type="checkbox" name="active" defaultChecked={option.active} /> Modalidad
              activa
            </label>
            <label>
              <input
                type="checkbox"
                name="recommended"
                key={String(option.recommended)}
                defaultChecked={option.recommended}
              />{" "}
              Recomendada
            </label>
            <button type="submit">{pending ? "Guardando…" : "Guardar modalidad"}</button>
          </div>
          <p className={styles.wide} role="status">
            {message}
          </p>
        </fieldset>
      </form>
    </details>
  );
}
