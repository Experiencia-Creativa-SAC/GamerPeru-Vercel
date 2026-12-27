"use client";

import { useState, useTransition } from "react";
import { saveDeliveryPolicy } from "@/lib/checkout/admin-delivery-actions";
import {
  DELIVERY_NAMES,
  type DeliveryModality,
  type DeliveryPolicy,
} from "@/lib/checkout/delivery";

const days = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const toSoles = (value: number) => (value / 100).toFixed(2);
const toCents = (value: string) =>
  /^\d{1,5}(?:[.,]\d{1,2})?$/.test(value.trim())
    ? Math.round(Number(value.trim().replace(",", ".")) * 100)
    : NaN;
const toRows = (policy: DeliveryPolicy) =>
  policy.rates
    .map((row) =>
      [
        row.province,
        row.district,
        toSoles(row.basePriceCents),
        row.available ? "sí" : "no",
        row.parentDistrict ?? "",
        row.maxWeightGrams ?? "",
        row.requiresDimensionCheck ? "sí" : "no",
        row.conditions ?? "",
      ].join(";")
    )
    .join("\n");

export function DeliveryEditor({
  mode,
  policy,
  active,
}: {
  mode: DeliveryModality;
  policy: DeliveryPolicy;
  active: boolean;
}) {
  const [rates, setRates] = useState(toRows(policy));
  const [cutoffs, setCutoffs] = useState(policy.cutoffs);
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  const local = mode === "SCHEDULED" || mode === "URGENT";
  const setCutoff = (index: number, changes: Partial<DeliveryPolicy["cutoffs"][number]>) => {
    setCutoffs((rows) => rows.map((row, i) => (i === index ? { ...row, ...changes } : row)));
  };

  function save(form: FormData) {
    setMessage("");
    const rows = rates
      .split(/\r?\n/)
      .filter((line) => line.trim())
      .map((line) => {
        const [
          province,
          district,
          amount,
          available,
          parentDistrict,
          weight,
          dimensions,
          ...notes
        ] = line.split(";").map((cell) => cell.trim());
        if (
          !["sí", "si", "no"].includes(available ?? "") ||
          !["sí", "si", "no", ""].includes(dimensions ?? "")
        )
          return null;
        return {
          province,
          district,
          basePriceCents: toCents(amount ?? ""),
          available: available !== "no",
          parentDistrict: parentDistrict?.length ? parentDistrict : undefined,
          maxWeightGrams: weight ? Number(weight) : null,
          requiresDimensionCheck: dimensions === "sí" || dimensions === "si",
          conditions: notes.join("; ") || undefined,
        };
      });
    if (rows.some((row) => !row || !Number.isFinite(row.basePriceCents))) {
      setMessage("Revisa las tarifas y los campos con valores sí o no.");
      return;
    }
    const surchargeCents =
      mode === "URGENT" ? toCents(String(form.get("surcharge") ?? "")) : policy.surchargeCents;
    const agencyTransferCents =
      mode === "PROVINCES"
        ? toCents(String(form.get("agency") ?? ""))
        : (policy.agencyTransferCents ?? 0);
    if (!Number.isFinite(surchargeCents) || !Number.isFinite(agencyTransferCents)) {
      setMessage("Ingresa un importe válido.");
      return;
    }
    startTransition(async () => {
      try {
        const result = await saveDeliveryPolicy(
          mode,
          mode === "URGENT" ? form.has("active") : null,
          {
            surchargeCents,
            agencyTransferCents,
            cutoffs,
            rates: rows,
            cashOnDeliveryEnabled: local && form.has("cashOnDelivery"),
          }
        );
        setMessage(result.message);
      } catch {
        setMessage("No se pudo guardar la modalidad.");
      }
    });
  }

  return (
    <details>
      <summary>{DELIVERY_NAMES[mode]}</summary>
      <form action={save}>
        <fieldset disabled={pending}>
          <legend>Configuración comercial</legend>
          {mode === "URGENT" && (
            <p>
              <label>
                <input type="checkbox" name="active" defaultChecked={active} /> Disponible en
                checkout
              </label>
            </p>
          )}
          {local && (
            <>
              <p>
                <label>
                  <input
                    type="checkbox"
                    name="cashOnDelivery"
                    defaultChecked={policy.cashOnDeliveryEnabled}
                  />{" "}
                  Habilitar contraentrega. Dinsides cobra solo los productos al entregar.
                </label>
              </p>
              <label>
                Tarifario por zona y sector
                <textarea
                  rows={10}
                  cols={80}
                  value={rates}
                  onChange={(e) => setRates(e.target.value)}
                />
              </label>
              <p>
                Una fila por sector. Separa con punto y coma los campos provincia, distrito o
                sector, soles, disponible (sí o no), distrito principal, peso máximo en gramos,
                requiere validar dimensiones (sí o no) y condiciones.
              </p>
            </>
          )}
          {mode === "URGENT" && (
            <p>
              <label>
                Recargo por urgencia (S/){" "}
                <input
                  name="surcharge"
                  required
                  inputMode="decimal"
                  defaultValue={toSoles(policy.surchargeCents)}
                />
              </label>
            </p>
          )}
          {mode === "PROVINCES" && (
            <p>
              <label>
                Traslado hasta la agencia (S/){" "}
                <input
                  name="agency"
                  required
                  inputMode="decimal"
                  defaultValue={toSoles(policy.agencyTransferCents ?? 0)}
                />
              </label>
            </p>
          )}
          {mode === "SCHEDULED" && (
            <div>
              <h2>Cierres y días de reparto (hora de Lima)</h2>
              {cutoffs.map((row, index) => (
                <p key={index}>
                  <label>
                    Cierre{" "}
                    <select
                      value={row.day}
                      onChange={(e) => setCutoff(index, { day: Number(e.target.value) })}
                    >
                      {days.map((day, i) => (
                        <option key={day} value={i}>
                          {day}
                        </option>
                      ))}
                    </select>
                  </label>{" "}
                  <label>
                    Hora{" "}
                    <input
                      type="time"
                      required
                      value={`${String(row.hour).padStart(2, "0")}:${String(row.minute).padStart(2, "0")}`}
                      onChange={(e) => {
                        const [hour, minute] = e.target.value.split(":").map(Number);
                        if (hour !== undefined && minute !== undefined)
                          setCutoff(index, { hour, minute });
                      }}
                    />
                  </label>{" "}
                  <label>
                    Reparto{" "}
                    <select
                      value={row.deliveryDay}
                      onChange={(e) => setCutoff(index, { deliveryDay: Number(e.target.value) })}
                    >
                      {days.map((day, i) => (
                        <option key={day} value={i}>
                          {day}
                        </option>
                      ))}
                    </select>
                  </label>{" "}
                  <button
                    type="button"
                    disabled={cutoffs.length <= 1}
                    onClick={() => setCutoffs((rows) => rows.filter((_, i) => i !== index))}
                  >
                    Quitar
                  </button>
                </p>
              ))}
              <button
                type="button"
                disabled={cutoffs.length >= 7}
                onClick={() =>
                  setCutoffs((rows) => [...rows, { day: 2, hour: 22, minute: 0, deliveryDay: 3 }])
                }
              >
                Añadir horario
              </button>
            </div>
          )}
          <button type="submit">Guardar modalidad</button>
        </fieldset>
        <p role="status">{message}</p>
      </form>
    </details>
  );
}
