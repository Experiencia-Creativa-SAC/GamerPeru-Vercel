"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { auditEvents, orders, shippingMethods } from "@/db/schema";
import { getVerifiedAuthContext } from "@/lib/auth/rbac";
import { DELIVERY_CODES, deliveryPolicySchema, modalitySchema } from "./delivery";

type SaveResult = { ok: boolean; message: string };

export async function saveDeliveryPolicy(
  input: unknown,
  active: boolean,
  rawPolicy: unknown
): Promise<SaveResult> {
  const auth = await getVerifiedAuthContext();
  if (auth.status !== "READY" || !auth.permissions.has("staff:manage"))
    return { ok: false, message: "Acceso denegado." };
  const mode = modalitySchema.safeParse(input);
  const policy = deliveryPolicySchema.safeParse(rawPolicy);
  if (!mode.success || !policy.success || typeof active !== "boolean") {
    return {
      ok: false,
      message: policy.success
        ? "Selecciona una modalidad válida."
        : (policy.error.issues[0]?.message ?? "Revisa el tarifario."),
    };
  }
  const saved = await db.transaction(async (tx) => {
    const [method] = await tx
      .update(shippingMethods)
      .set({ checkoutPolicy: policy.data, isActive: active })
      .where(eq(shippingMethods.code, DELIVERY_CODES[mode.data]))
      .returning({ id: shippingMethods.id });
    if (!method) return false;
    await tx.insert(auditEvents).values({
      actorType: "ADMIN",
      actorId: auth.authUserId,
      action: "DELIVERY_POLICY_UPDATED",
      targetType: "SHIPPING_METHOD",
      targetId: method.id,
      metadata: { modality: mode.data, active },
    });
    return true;
  });
  if (!saved) return { ok: false, message: "Modalidad sin configurar." };
  revalidatePath("/admin/entregas");
  revalidatePath("/checkout");
  return { ok: true, message: "Configuración guardada." };
}

export async function recordWhatsAppAdvance(
  _state: SaveResult,
  data: FormData
): Promise<SaveResult> {
  const auth = await getVerifiedAuthContext();
  if (auth.status !== "READY" || !auth.permissions.has("orders:verify"))
    return { ok: false, message: "Acceso denegado." };
  const orderNumber = data.get("orderNumber");
  const soles = data.get("soles");
  if (
    typeof orderNumber !== "string" ||
    !/^GP-[0-9A-Z]{8}$/.test(orderNumber) ||
    typeof soles !== "string" ||
    !/^\d{1,8}(?:[.,]\d{1,2})?$/.test(soles)
  ) {
    return { ok: false, message: "Ingresa un importe válido." };
  }
  const received = Math.round(Number(soles.replace(",", ".")) * 100);
  const saved = await db.transaction(async (tx) => {
    const [order] = await tx
      .select({ id: orders.id, status: orders.status, details: orders.whatsappDetails })
      .from(orders)
      .where(eq(orders.orderNumber, orderNumber))
      .for("update");
    if (order?.status !== "PENDING" || !order.details || received > order.details.advanceCents)
      return false;
    const previous = order.details.advanceReceivedCents ?? 0;
    if (previous === received) return true;
    await tx
      .update(orders)
      .set({ whatsappDetails: { ...order.details, advanceReceivedCents: received } })
      .where(eq(orders.id, order.id));
    await tx.insert(auditEvents).values({
      actorType: "ADMIN",
      actorId: auth.authUserId,
      action: "CHECKOUT_ADVANCE_RECORDED",
      targetType: "ORDER",
      targetId: order.id,
      metadata: { previous, received },
    });
    return true;
  });
  if (!saved)
    return {
      ok: false,
      message: "El pedido no está pendiente o el importe supera el adelanto requerido.",
    };
  revalidatePath(`/admin/orders/${orderNumber}`);
  return { ok: true, message: "Adelanto registrado. El estado del pago no ha cambiado." };
}
