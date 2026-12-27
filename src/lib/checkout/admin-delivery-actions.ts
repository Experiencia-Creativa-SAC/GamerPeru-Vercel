"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { auditEvents, orders, payments, shippingMethods } from "@/db/schema";
import { getVerifiedAuthContext } from "@/lib/auth/rbac";
import {
  allocateOrderInventoryAfterPaymentApproval,
  reacquireOrderInventoryAfterLatePayment,
} from "@/lib/inventory/service";
import {
  DELIVERY_CODES,
  INDIVIDUAL_COURIER_PICKUP_CENTS,
  deliveryPolicySchema,
  modalitySchema,
} from "./delivery";

import { revalidateDeliveryPresentation } from "./delivery-presentation-reader";

type SaveResult = { ok: boolean; message: string };
const orderNumberPattern = /^GP-[0-9A-Z]{8}$/;

function parseSoles(value: FormDataEntryValue | null): number | undefined {
  if (typeof value !== "string" || !/^\d{1,8}(?:[.,]\d{1,2})?$/.test(value.trim())) {
    return undefined;
  }
  const cents = Math.round(Number(value.trim().replace(",", ".")) * 100);
  return cents <= 2_147_483_647 ? cents : undefined;
}

export async function saveDeliveryPolicy(
  input: unknown,
  active: boolean | null,
  rawPolicy: unknown
): Promise<SaveResult> {
  const auth = await getVerifiedAuthContext();
  if (auth.status !== "READY" || !auth.permissions.has("staff:manage"))
    return { ok: false, message: "Acceso denegado." };
  const mode = modalitySchema.safeParse(input);
  const policy = deliveryPolicySchema.safeParse(rawPolicy);
  if (!mode.success || !policy.success || (active !== null && typeof active !== "boolean")) {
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
      .set({ checkoutPolicy: policy.data, ...(active === null ? {} : { isActive: active }) })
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
  revalidateDeliveryPresentation();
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
  const received = parseSoles(data.get("soles"));
  if (
    typeof orderNumber !== "string" ||
    !orderNumberPattern.test(orderNumber) ||
    received === undefined
  ) {
    return { ok: false, message: "Ingresa un importe válido." };
  }
  const result = await db.transaction(async (tx): Promise<SaveResult> => {
    const [ref] = await tx
      .select({ id: orders.id })
      .from(orders)
      .where(eq(orders.orderNumber, orderNumber));
    const unavailable = { ok: false, message: "El pedido no admite registrar este adelanto." };
    if (!ref) return unavailable;

    // Match the Payment -> Order -> Reservations -> Items lock order used by expiration.
    const [payment] = await tx
      .select()
      .from(payments)
      .where(eq(payments.orderId, ref.id))
      .for("update");
    const [order] = await tx.select().from(orders).where(eq(orders.id, ref.id)).for("update");
    const details = order?.whatsappDetails;
    if (!order || !details) return unavailable;
    const previous = details.advanceReceivedCents ?? 0;

    if (details.payment === "CASH_ON_DELIVERY") {
      if (received <= 0 || received !== details.advanceCents || received !== order.shippingCents) {
        return {
          ok: false,
          message: "Para confirmar la contraentrega, verifica el importe completo del delivery.",
        };
      }
      const confirmed = {
        ok: true,
        message: "Adelanto verificado. Pedido confirmado e inventario asignado.",
      };
      if (details.advanceVerifiedAt && previous === received && payment?.status === "PAID") {
        return confirmed;
      }
      if (
        (order.status !== "PENDING" && order.status !== "EXPIRED") ||
        (details.modality !== "SCHEDULED" && details.modality !== "URGENT") ||
        details.shippingCents !== received ||
        details.balanceCents !== order.totalCents - received ||
        order.currency !== "PEN" ||
        payment?.paymentMethodCode !== "CASH_ON_DELIVERY" ||
        payment.amountCents !== received ||
        payment.currency !== order.currency ||
        payment.status !== "UNPAID"
      ) {
        return unavailable;
      }

      const inventoryInput = {
        orderId: order.id,
        actorId: auth.authUserId,
        referenceId: order.id,
        notes: "Inventario asignado tras verificar el adelanto del delivery.",
      };
      const allocation =
        order.status === "EXPIRED"
          ? await reacquireOrderInventoryAfterLatePayment(tx, inventoryInput)
          : await allocateOrderInventoryAfterPaymentApproval(tx, {
              ...inventoryInput,
              allowActiveReservations: true,
              allowUnreservedOrder: true,
            });
      if (!allocation.success) {
        return {
          ok: false,
          message:
            allocation.code === "INSUFFICIENT_STOCK_FOR_REACQUISITION"
              ? "Sin stock disponible. Si ya recibiste el adelanto, coordina la devolución manual y deja constancia en las notas del pedido."
              : "No se pudo asignar el inventario. Revisa el pedido antes de verificar el adelanto.",
        };
      }

      const now = new Date();
      await tx
        .update(payments)
        .set({ status: "PAID", updatedAt: now })
        .where(eq(payments.id, payment.id));
      await tx
        .update(orders)
        .set({
          status: "CONFIRMED",
          updatedAt: now,
          whatsappDetails: {
            ...details,
            advanceReceivedCents: received,
            advanceVerifiedAt: now.toISOString(),
          },
        })
        .where(eq(orders.id, order.id));
      await tx.insert(auditEvents).values({
        actorType: "ADMIN",
        actorId: auth.authUserId,
        action: "CHECKOUT_DELIVERY_ADVANCE_VERIFIED",
        targetType: "Order",
        targetId: order.id,
        metadata: { previous, received, paymentId: payment.id },
      });
      return confirmed;
    }

    if (order.status !== "PENDING" || received > details.advanceCents) return unavailable;
    const saved = { ok: true, message: "Adelanto registrado. El estado del pago no ha cambiado." };
    if (previous === received) return saved;
    await tx
      .update(orders)
      .set({ whatsappDetails: { ...details, advanceReceivedCents: received } })
      .where(eq(orders.id, order.id));
    await tx.insert(auditEvents).values({
      actorType: "ADMIN",
      actorId: auth.authUserId,
      action: "CHECKOUT_ADVANCE_RECORDED",
      targetType: "ORDER",
      targetId: order.id,
      metadata: { previous, received },
    });
    return saved;
  });
  if (result.ok) {
    revalidatePath(`/admin/orders/${orderNumber}`);
    revalidatePath("/admin/orders");
    revalidatePath(`/checkout/confirmacion/${orderNumber}`);
  }
  return result;
}

export async function recordCourierAmounts(
  _state: SaveResult,
  data: FormData
): Promise<SaveResult> {
  const auth = await getVerifiedAuthContext();
  if (auth.status !== "READY" || !auth.permissions.has("orders:verify"))
    return { ok: false, message: "Acceso denegado." };
  const orderNumber = data.get("orderNumber");
  const delivery = data.get("delivery");
  const pickup = data.get("pickup");
  const settlement = data.get("settlement");
  const deliveryCents = delivery === "" ? null : parseSoles(delivery);
  const pickupCents = pickup === "" ? null : parseSoles(pickup);
  const settlementCents = settlement === "" ? null : parseSoles(settlement);
  if (
    typeof orderNumber !== "string" ||
    !orderNumberPattern.test(orderNumber) ||
    deliveryCents === undefined ||
    settlementCents === undefined ||
    (pickupCents !== null && pickupCents !== 0 && pickupCents !== INDIVIDUAL_COURIER_PICKUP_CENTS)
  ) {
    return { ok: false, message: "Revisa los importes logísticos." };
  }

  const saved = await db.transaction(async (tx) => {
    const [order] = await tx
      .select()
      .from(orders)
      .where(eq(orders.orderNumber, orderNumber))
      .for("update");
    const details = order?.whatsappDetails;
    if (
      !order ||
      details?.payment !== "CASH_ON_DELIVERY" ||
      !details.advanceVerifiedAt ||
      order.currency !== "PEN" ||
      !["CONFIRMED", "PROCESSING", "FULFILLED"].includes(order.status) ||
      (pickupCents === 0 && order.status !== "FULFILLED") ||
      (settlementCents !== null &&
        (order.status !== "FULFILLED" || settlementCents > details.balanceCents))
    )
      return false;

    const courierAmounts = { deliveryCents, pickupCents, settlementCents };
    const previous = details.courierAmounts;
    if (
      previous?.deliveryCents === deliveryCents &&
      previous.pickupCents === pickupCents &&
      previous.settlementCents === settlementCents
    )
      return true;

    await tx
      .update(orders)
      .set({ whatsappDetails: { ...details, courierAmounts } })
      .where(eq(orders.id, order.id));
    await tx.insert(auditEvents).values({
      actorType: "ADMIN",
      actorId: auth.authUserId,
      action: "CHECKOUT_COURIER_AMOUNTS_RECORDED",
      targetType: "Order",
      targetId: order.id,
      metadata: { previous, courierAmounts },
    });
    return true;
  });

  if (!saved) {
    return {
      ok: false,
      message:
        "Registra el recojo agrupado gratuito y la liquidación después de la entrega. La liquidación no puede superar el saldo de productos.",
    };
  }
  revalidatePath(`/admin/orders/${orderNumber}`);
  return { ok: true, message: "Importes del courier guardados." };
}
