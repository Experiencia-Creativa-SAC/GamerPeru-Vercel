import { inArray } from "drizzle-orm";
import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { db } from "@/db";
import { shippingMethods } from "@/db/schema";
import { getVerifiedAuthContext } from "@/lib/auth/rbac";
import { DELIVERY_CODES, deliveryPolicySchema } from "@/lib/checkout/delivery";
import { readDeliveryPresentation } from "@/lib/checkout/delivery-presentation-reader";
import { DeliveryEditor } from "./delivery-editor";
import { DeliveryPresentationEditor } from "./delivery-presentation-editor";

export const dynamic = "force-dynamic";

const commercialModes = ["SCHEDULED", "URGENT", "PROVINCES"] as const;

export default async function DeliverySettingsPage() {
  const auth = await getVerifiedAuthContext();
  if (auth.status !== "READY" || !auth.permissions.has("staff:manage")) return <AdminForbidden />;

  const [options, rows] = await Promise.all([
    readDeliveryPresentation(),
    db
      .select({
        code: shippingMethods.code,
        policy: shippingMethods.checkoutPolicy,
        active: shippingMethods.isActive,
      })
      .from(shippingMethods)
      .where(
        inArray(
          shippingMethods.code,
          commercialModes.map((mode) => DELIVERY_CODES[mode])
        )
      ),
  ]);

  return (
    <section>
      <h1>Entregas y tarifario</h1>
      <h2>Modalidades de entrega</h2>
      <p>
        La información se publica en las fichas de productos. Comparte las direcciones privadas solo
        al coordinar el pedido.
      </p>
      <p>
        El costo mostrado aquí es informativo para WhatsApp. El checkout sigue usando el tarifario
        comercial.
      </p>
      {options.map((option) => (
        <DeliveryPresentationEditor key={option.mode} option={option} />
      ))}
      <h2>Tarifario comercial</h2>
      {commercialModes.map((mode) => {
        const row = rows.find((method) => method.code === DELIVERY_CODES[mode]);
        const policy = deliveryPolicySchema.safeParse(row?.policy);
        return row && policy.success ? (
          <DeliveryEditor key={mode} mode={mode} policy={policy.data} active={row.active} />
        ) : null;
      })}
    </section>
  );
}
