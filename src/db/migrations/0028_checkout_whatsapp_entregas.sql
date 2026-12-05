ALTER TABLE "orders" ADD COLUMN "whatsapp_details" jsonb;--> statement-breakpoint
ALTER TABLE "shipping_methods" ADD COLUMN "checkout_policy" jsonb;
--> statement-breakpoint
-- Dinsides Courier Premium, recibido el 3 de diciembre de 2026. Importes con IGV.
-- Las sedes de recojo del courier no se cobran ni se ofrecen como recojo GamerPerú.
WITH premium(province, district, cents, parent_district) AS (
  VALUES
    ('Lima', 'Breña', 800, NULL),
    ('Lima', 'Barranco', 1000, NULL),
    ('Lima', 'Cercado de Lima', 1000, 'Lima'),
    ('Lima', 'El Agustino', 1000, NULL),
    ('Lima', 'Jesús María', 1000, NULL),
    ('Lima', 'La Molina', 1000, NULL),
    ('Lima', 'La Victoria', 1000, NULL),
    ('Lima', 'Lince', 1000, NULL),
    ('Lima', 'Magdalena del Mar', 1000, NULL),
    ('Lima', 'Miraflores', 1000, NULL),
    ('Lima', 'Pueblo Libre', 1000, NULL),
    ('Lima', 'Rímac', 1000, NULL),
    ('Lima', 'San Borja', 1000, NULL),
    ('Lima', 'San Isidro', 1000, NULL),
    ('Lima', 'San Juan de Lurigancho', 1000, NULL),
    ('Lima', 'San Luis', 1000, NULL),
    ('Lima', 'San Miguel', 1000, NULL),
    ('Lima', 'Santa Anita', 1000, NULL),
    ('Lima', 'Santiago de Surco', 1000, NULL),
    ('Lima', 'Salamanca – Ate', 1000, 'Ate'),
    ('Lima', 'Surquillo', 1000, NULL),
    ('Lima', 'Ate', 1200, NULL),
    ('Callao', 'Bellavista', 1200, NULL),
    ('Callao', 'Callao', 1200, NULL),
    ('Lima', 'Carabayllo', 1200, NULL),
    ('Callao', 'Carmen de la Legua', 1200, 'Carmen de la Legua Reynoso'),
    ('Lima', 'Comas', 1200, NULL),
    ('Lima', 'Chorrillos', 1200, NULL),
    ('Callao', 'El Márquez – Callao', 1200, 'Callao'),
    ('Lima', 'Huaycán – Ate', 1200, 'Ate'),
    ('Lima', 'Independencia', 1200, NULL),
    ('Callao', 'La Perla', 1200, NULL),
    ('Callao', 'La Punta', 1200, NULL),
    ('Lima', 'Los Olivos', 1200, NULL),
    ('Callao', 'Mi Perú', 1200, NULL),
    ('Lima', 'Puente Piedra', 1200, NULL),
    ('Lima', 'San Juan de Miraflores', 1200, NULL),
    ('Lima', 'San Martín de Porres', 1200, NULL),
    ('Lima', 'Santa Clara – Ate', 1200, 'Ate'),
    ('Callao', 'Ventanilla', 1200, NULL),
    ('Lima', 'Villa El Salvador', 1200, NULL),
    ('Lima', 'Villa María del Triunfo', 1200, NULL),
    ('Lima', 'Huachipa', 1400, 'Lurigancho'),
    ('Huarochirí', 'Jicamarca Anexo 22', 1400, NULL),
    ('Lima', 'Lurín', 1400, NULL),
    ('Lima', 'Lurigancho – Chosica', 1400, 'Lurigancho'),
    ('Lima', 'Ancón', 1700, NULL),
    ('Lima', 'Cieneguilla', 1700, NULL),
    ('Lima', 'Chaclacayo', 1700, NULL),
    ('Lima', 'Manchay', 1700, 'Pachacámac'),
    ('Lima', 'Punta Hermosa', 1700, NULL),
    ('Lima', 'Santa Rosa', 1700, NULL),
    ('Lima', 'Pachacámac', 1900, NULL),
    ('Lima', 'Cajamarquilla', 2100, 'Lurigancho'),
    ('Huarochirí', 'Jicamarca Anexo 8', 2100, NULL),
    ('Lima', 'Punta Negra', 2100, NULL),
    ('Lima', 'Chosica', 2200, 'Lurigancho'),
    ('Lima', 'San Bartolo', 2200, NULL),
    ('Huarochirí', 'Ricardo Palma', 2500, NULL),
    ('Huarochirí', 'Santa Eulalia', 2500, NULL),
    ('Lima', 'Santa María del Mar', 2500, NULL),
    ('Lima', 'Pucusana', 2800, NULL)
), configured AS (
  SELECT
    jsonb_build_array(
      jsonb_build_object('day', 2, 'hour', 22, 'minute', 0, 'deliveryDay', 3),
      jsonb_build_object('day', 5, 'hour', 22, 'minute', 0, 'deliveryDay', 6)
    ) AS cutoffs,
    jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'province', province, 'district', district, 'basePriceCents', cents,
      'parentDistrict', parent_district, 'available', true
    )) ORDER BY province, district) AS rates
  FROM premium
)
INSERT INTO shipping_methods (id, code, name, base_price_cents, is_active, checkout_policy)
SELECT gen_random_uuid(), method.code, method.name, 0, true, jsonb_build_object(
  'cutoffs', configured.cutoffs,
  'rates', CASE WHEN method.local_delivery THEN configured.rates ELSE '[]'::jsonb END,
  'surchargeCents', method.surcharge, 'agencyTransferCents', method.agency,
  'cashOnDeliveryEnabled', false
)
FROM configured CROSS JOIN (VALUES
  ('GP_SCHEDULED', 'Delivery programado', true, 0, 0),
  ('GP_URGENT', 'Delivery urgente', true, 800, 0),
  ('GP_PICKUP', 'Recojo gratuito', false, 0, 0),
  ('GP_PROVINCES', 'Envío a provincias', false, 0, 500)
) AS method(code, name, local_delivery, surcharge, agency)
ON CONFLICT (code) DO NOTHING;
--> statement-breakpoint
-- Las instrucciones de coordinación no contienen cuentas bancarias ni datos privados.
INSERT INTO payment_method_configurations (id, code, name, method_type, is_active, display_order)
VALUES
  (gen_random_uuid(), 'TRANSFER_MANUAL', 'Transferencia bancaria', 'MANUAL', true, 2),
  (gen_random_uuid(), 'CASH_ON_DELIVERY', 'Pago contraentrega', 'MANUAL', true, 3),
  (gen_random_uuid(), 'PAY_ON_PICKUP', 'Pago al recoger', 'MANUAL', true, 4)
ON CONFLICT (code) DO NOTHING;
--> statement-breakpoint
INSERT INTO payment_instruction_versions
  (id, payment_method_code, version_number, recipient_name, account_identifier, instruction_text)
SELECT gen_random_uuid(), method.code, 1, 'Gamer Perú', '', method.instructions
FROM (VALUES
  ('TRANSFER_MANUAL', 'Coordina la transferencia y solicita los datos bancarios oficiales por WhatsApp.'),
  ('CASH_ON_DELIVERY', 'Coordina el adelanto del delivery. El courier cobra únicamente el saldo del producto tras confirmar la coordinación.'),
  ('PAY_ON_PICKUP', 'Coordina el recojo por WhatsApp y paga al recibir tus productos.')
) AS method(code, instructions)
WHERE EXISTS (SELECT 1 FROM payment_method_configurations c WHERE c.code = method.code AND c.current_instruction_version_id IS NULL)
ON CONFLICT (payment_method_code, version_number) DO NOTHING;
--> statement-breakpoint
UPDATE payment_method_configurations AS c
SET current_instruction_version_id = i.id
FROM payment_instruction_versions AS i
WHERE c.code IN ('TRANSFER_MANUAL', 'CASH_ON_DELIVERY', 'PAY_ON_PICKUP')
  AND c.code = i.payment_method_code AND i.version_number = 1 AND c.current_instruction_version_id IS NULL;
