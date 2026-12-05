"use client";

import { useActionState } from "react";
import { recordWhatsAppAdvance } from "@/lib/checkout/admin-delivery-actions";

export function ReceivedAdvance({
  orderNumber,
  receivedCents,
}: {
  orderNumber: string;
  receivedCents: number;
}) {
  const [result, action, pending] = useActionState(recordWhatsAppAdvance, {
    ok: false,
    message: "",
  });
  return (
    <form action={action}>
      <input type="hidden" name="orderNumber" value={orderNumber} />
      <label>
        Adelanto comprobado (S/){" "}
        <input
          name="soles"
          required
          inputMode="decimal"
          defaultValue={(receivedCents / 100).toFixed(2)}
        />
      </label>{" "}
      <button type="submit" disabled={pending}>
        Registrar adelanto
      </button>
      {result.message && <p role="status">{result.message}</p>}
    </form>
  );
}
