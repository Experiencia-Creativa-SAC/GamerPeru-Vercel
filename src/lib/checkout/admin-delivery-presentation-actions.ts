"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { auditEvents, shippingMethods } from "@/db/schema";
import { getVerifiedAuthContext } from "@/lib/auth/rbac";
import {
  DEFAULT_DELIVERY_PRESENTATION,
  DELIVERY_PRESENTATION_CODE,
  PUBLIC_CHECKOUT_DELIVERY_CODES,
  deliveryPresentationEditSchema,
  deliveryPresentationSchema,
  publicDeliveryModeSchema,
  updateDeliveryPresentation,
} from "./delivery-presentation";
import { revalidateDeliveryPresentation } from "./delivery-presentation-reader";

export async function saveDeliveryPresentation(rawMode: unknown, input: unknown) {
  const auth = await getVerifiedAuthContext();
  if (auth.status !== "READY" || !auth.permissions.has("staff:manage")) {
    return { ok: false, message: "Acceso denegado." };
  }

  const mode = publicDeliveryModeSchema.safeParse(rawMode);
  const fields = deliveryPresentationEditSchema.safeParse(input);
  if (!mode.success || !fields.success) {
    return { ok: false, message: "Revisa el nombre, el costo y los datos de la modalidad." };
  }

  const saved = await db.transaction(async (tx) => {
    const code = mode.data === "EXPRESS" ? null : PUBLIC_CHECKOUT_DELIVERY_CODES[mode.data];
    if (code) {
      const [method] = await tx
        .select({ id: shippingMethods.id })
        .from(shippingMethods)
        .where(eq(shippingMethods.code, code))
        .for("update");
      if (!method) return false;

      await tx
        .update(shippingMethods)
        .set({ isActive: fields.data.active })
        .where(eq(shippingMethods.id, method.id));
    }

    // This reserved, inactive row cannot be selected in either checkout implementation.
    // Older admin actions update only known shipping codes and never overwrite this document.
    await tx
      .insert(shippingMethods)
      .values({
        code: DELIVERY_PRESENTATION_CODE,
        name: "Presentación pública de modalidades",
        basePriceCents: 0,
        isActive: false,
        checkoutPolicy: DEFAULT_DELIVERY_PRESENTATION,
      })
      .onConflictDoNothing({ target: shippingMethods.code });
    const [settings] = await tx
      .select({ id: shippingMethods.id, config: shippingMethods.checkoutPolicy })
      .from(shippingMethods)
      .where(eq(shippingMethods.code, DELIVERY_PRESENTATION_CODE))
      .for("update");
    if (!settings) throw new Error("Falta la configuración de modalidades.");

    const next = updateDeliveryPresentation(
      deliveryPresentationSchema.parse(settings.config),
      mode.data,
      fields.data
    );
    await tx
      .update(shippingMethods)
      .set({ checkoutPolicy: next })
      .where(eq(shippingMethods.id, settings.id));
    await tx.insert(auditEvents).values({
      actorType: "ADMIN",
      actorId: auth.authUserId,
      action: "DELIVERY_PRESENTATION_UPDATED",
      targetType: "SHIPPING_METHOD",
      targetId: settings.id,
      metadata: { modality: mode.data, active: fields.data.active, order: fields.data.order },
    });
    return true;
  });

  if (!saved) return { ok: false, message: "Falta el método de entrega en el tarifario." };
  revalidateDeliveryPresentation();
  revalidatePath("/admin/entregas");
  revalidatePath("/checkout");
  return { ok: true, message: "Modalidad guardada." };
}
