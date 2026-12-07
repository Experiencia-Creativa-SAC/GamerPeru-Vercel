-- Las modalidades con tarifa local ya tienen un medio de pago contraentrega configurado.
UPDATE shipping_methods
SET checkout_policy = jsonb_set(checkout_policy, '{cashOnDeliveryEnabled}', 'true'::jsonb)
WHERE code IN ('GP_SCHEDULED', 'GP_URGENT')
  AND jsonb_typeof(checkout_policy) = 'object';
--> statement-breakpoint
-- En las solicitudes aún impagadas, el pago de la tienda representa solo el delivery.
UPDATE payments AS p
SET amount_cents = o.shipping_cents
FROM orders AS o
WHERE p.order_id = o.id
  AND p.payment_method_code = 'CASH_ON_DELIVERY'
  AND p.status = 'UNPAID'
  AND p.refunded_amount_cents = 0
  AND o.status IN ('PENDING', 'EXPIRED')
  AND o.whatsapp_details ->> 'payment' = 'CASH_ON_DELIVERY'
  AND o.whatsapp_details -> 'advanceCents' = to_jsonb(o.shipping_cents)
  AND o.shipping_cents > 0
  AND p.amount_cents = o.total_cents;
