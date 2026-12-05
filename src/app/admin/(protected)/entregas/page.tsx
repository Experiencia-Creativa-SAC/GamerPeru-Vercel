import { eq } from "drizzle-orm";
import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { db } from "@/db";
import { shippingMethods } from "@/db/schema";
import { getVerifiedAuthContext } from "@/lib/auth/rbac";
import {
  DELIVERY_CODES,
  deliveryPolicySchema,
  type DeliveryModality,
} from "@/lib/checkout/delivery";
import { DeliveryEditor } from "./delivery-editor";

export const dynamic = "force-dynamic";

export default async function DeliverySettingsPage() {
  const auth = await getVerifiedAuthContext();
  if (auth.status !== "READY" || !auth.permissions.has("staff:manage")) return <AdminForbidden />;
  const modes = await Promise.all(
    Object.entries(DELIVERY_CODES).map(async ([mode, code]) => {
      const [method] = await db
        .select({ policy: shippingMethods.checkoutPolicy, active: shippingMethods.isActive })
        .from(shippingMethods)
        .where(eq(shippingMethods.code, code));
      const parsed = deliveryPolicySchema.safeParse(method?.policy);
      return method && parsed.success
        ? { mode: mode as DeliveryModality, policy: parsed.data, active: method.active }
        : null;
    })
  );
  return (
    <section>
      <h1>Entregas y tarifario</h1>
      <p>
        Tarifario Premium de Dinsides Courier. El recojo en el punto de entrega es gratuito y lo
        coordina Gamer Perú.
      </p>
      {modes.map((mode) => mode && <DeliveryEditor key={mode.mode} {...mode} />)}
    </section>
  );
}
