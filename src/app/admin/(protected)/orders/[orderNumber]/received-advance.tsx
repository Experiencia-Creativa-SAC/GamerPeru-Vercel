"use client";

import { useActionState } from "react";
import { recordCourierAmounts, recordWhatsAppAdvance } from "@/lib/checkout/admin-delivery-actions";
import { INDIVIDUAL_COURIER_PICKUP_CENTS } from "@/lib/checkout/delivery";
import type { WhatsAppOrderDetails } from "@/lib/checkout/types";

export function ReceivedAdvance({
  orderNumber,
  receivedCents,
  cashOnDelivery,
}: {
  orderNumber: string;
  receivedCents: number;
  cashOnDelivery: boolean;
}) {
  const [result, action, pending] = useActionState(recordWhatsAppAdvance, {
    ok: false,
    message: "",
  });
  return (
    <form action={action}>
      <input type="hidden" name="orderNumber" value={orderNumber} />
      <label>
        {cashOnDelivery ? "Importe recibido por delivery (S/)" : "Adelanto comprobado (S/)"}{" "}
        <input
          name="soles"
          required
          inputMode="decimal"
          defaultValue={cashOnDelivery ? undefined : (receivedCents / 100).toFixed(2)}
        />
      </label>{" "}
      <button type="submit" disabled={pending}>
        {cashOnDelivery ? "Verificar pago del delivery" : "Registrar adelanto"}
      </button>
      {result.message && <p role="status">{result.message}</p>}
    </form>
  );
}

export function CourierAmountsForm({
  orderNumber,
  amounts,
  delivered,
}: {
  orderNumber: string;
  amounts: WhatsAppOrderDetails["courierAmounts"];
  delivered: boolean;
}) {
  const [result, action, pending] = useActionState(recordCourierAmounts, {
    ok: false,
    message: "",
  });
  const pickupSoles = (INDIVIDUAL_COURIER_PICKUP_CENTS / 100).toFixed(2);
  const display = (cents: number | null | undefined) =>
    cents == null ? "" : (cents / 100).toFixed(2);
  return (
    <form action={action}>
      <input type="hidden" name="orderNumber" value={orderNumber} />
      <p>
        <label>
          Coste real del delivery (S/){" "}
          <input
            name="delivery"
            inputMode="decimal"
            defaultValue={display(amounts?.deliveryCents)}
          />
        </label>
      </p>
      <p>
        <label>
          Coste de recojo (S/){" "}
          <select name="pickup" defaultValue={display(amounts?.pickupCents)}>
            <option value="">Pendiente</option>
            <option value={pickupSoles}>S/ {pickupSoles} · Recojo individual</option>
            {delivered && <option value="0.00">S/ 0.00 · Dos o más pedidos entregados</option>}
          </select>
        </label>
      </p>
      {delivered ? (
        <p>
          <label>
            Liquidación de Dinsides recibida en BCP (S/){" "}
            <input
              name="settlement"
              inputMode="decimal"
              defaultValue={display(amounts?.settlementCents)}
            />
          </label>
        </p>
      ) : (
        <input type="hidden" name="settlement" value="" />
      )}
      <button type="submit" disabled={pending}>
        Guardar importes del courier
      </button>
      {result.message && <p role="status">{result.message}</p>}
    </form>
  );
}
