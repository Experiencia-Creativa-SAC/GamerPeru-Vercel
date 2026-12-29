-- Only for the disposable database used by the commercial availability browser tests.
DO $$
BEGIN
  IF current_database() <> 'gp_stock41' THEN
    RAISE EXCEPTION 'Commercial availability fixture requires gp_stock41';
  END IF;
END $$;

BEGIN;
INSERT INTO brands (id, slug, name, status)
VALUES ('41000000-0000-4000-8000-000000000001', 'stock-qa', 'Stock QA', 'PUBLISHED');

INSERT INTO products (id, brand_id, category_id, slug, name, status, is_featured)
SELECT ('41100000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
       '41000000-0000-4000-8000-000000000001', c.id, 'stock-qa-' || n,
       'StockQA Mouse ' || lpad(n::text, 3, '0'), 'PUBLISHED', n = 210
FROM generate_series(1, 210) n
CROSS JOIN categories c WHERE c.slug = 'mouses';

INSERT INTO product_variants (id, product_id, sku, title, price_cents)
SELECT ('41200000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
       ('41100000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
       'STOCK-QA-' || n, 'Negro', 20000 + n
FROM generate_series(1, 210) n;

INSERT INTO inventory_items (id, variant_id, location_id, quantity_on_hand, quantity_reserved, quantity_allocated)
SELECT ('41300000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
       ('41200000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
       (SELECT location_id FROM inventory_items WHERE variant_id = '33000000-0000-4000-8500-000000000001' LIMIT 1),
       CASE WHEN n <= 28 THEN 1 ELSE 0 END,
       CASE WHEN n BETWEEN 26 AND 27 THEN 1 ELSE 0 END,
       CASE WHEN n = 28 THEN 1 ELSE 0 END
FROM generate_series(1, 210) n;
COMMIT;
