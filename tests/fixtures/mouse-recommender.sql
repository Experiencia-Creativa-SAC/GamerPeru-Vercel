-- Only for the disposable mouse recommender database.
BEGIN;
CREATE TEMP TABLE mouse_fixture_products (
  n integer,
  slug text,
  name text,
  status text,
  private_image boolean,
  specs jsonb
) ON COMMIT DROP;

INSERT INTO mouse_fixture_products VALUES
  (1, 'atk-a9-plus-2-0', 'ATK A9 Plus 2.0', 'PUBLISHED', false,
    '{"peso":59,"forma":"simetrico","dimensiones":"125*64*40 mm"}'),
  (2, 'mchose-a7-v3-pro', 'MCHOSE A7 V3 Pro+', 'PUBLISHED', false,
    '{"peso":59,"forma":"simetrico","dimensiones":"125,8 × 63,2 × 39,8"}'),
  (3, 'mchose-k7-v2-ultra', 'MCHOSE K7 V2 Ultra+', 'PUBLISHED', false,
    '{"peso":59,"forma":"simetrico","dimensiones":"127,1 × 63,8 × 39,8 mm"}'),
  (4, 'mchose-k7-v2-ultra-white-gold', 'MCHOSE K7 V2 Ultra+', 'PUBLISHED', false,
    '{"peso":59,"forma":"simetrico"}'),
  (5, 'jinms-x7-ultra-black', 'JINMS X7 Ultra', 'PUBLISHED', false,
    '{"peso":56,"forma":"simetrico"}'),
  (6, 'atk-a9-pro-max-white', 'ATK A9 Pro Max 2.0', 'PUBLISHED', false,
    '{"peso":56,"peso_tolerancia":3,"forma":"simetrico"}'),
  (7, 'mouses-qa-archived', 'Mouse archivado QA', 'ARCHIVED', false, '{}'),
  (8, 'mouses-qa-private', 'Mouse con foto privada QA', 'PUBLISHED', true, '{}'),
  (9, 'mouses-qa-ambiguous', 'Mouse con variantes ambiguas QA', 'PUBLISHED', false, '{}'),
  (10, 'mouses-qa-incomplete', 'Mouse sin especificaciones QA', 'PUBLISHED', false, '{}'),
  (11, 'mouses-qa-draft', 'Mouse borrador QA', 'DRAFT', false, '{}');

INSERT INTO brands(id,slug,name,status) VALUES
  ('33000000-0000-4000-8000-000000000001','atk','ATK','PUBLISHED'),
  ('33000000-0000-4000-8000-000000000002','mchose','MCHOSE','PUBLISHED'),
  ('33000000-0000-4000-8000-000000000003','jinms','JINMS','PUBLISHED');
INSERT INTO categories(id,slug,name,status) VALUES
  ('33000000-0000-4000-8100-000000000001','mouses','Mouses','PUBLISHED');
INSERT INTO category_specification_schemas(id,category_id,schema_version,field_definitions)
VALUES ('33000000-0000-4000-8200-000000000001','33000000-0000-4000-8100-000000000001',1,'[]');
UPDATE categories SET current_spec_schema_id='33000000-0000-4000-8200-000000000001' WHERE slug='mouses';

INSERT INTO media_assets(id,object_key,mime_type,security_class,file_size_bytes,width,height)
SELECT ('33000000-0000-4000-8300-'||lpad(n::text,12,'0'))::uuid,
       CASE n
         WHEN 1 THEN 'products/atk/atk-a9-plus-2-0-black/18b6c3dd030f33a292560721200104f284323526a3acec3b53c949f0c36777ce.webp'
         WHEN 2 THEN 'products/mchose/mchose-a7-v3-pro-white/1ec2b591c83284c03cbf390a22b3d3b4d38c838a86b771cb8f3511e9abd6025f.webp'
         WHEN 3 THEN 'products/mchose/mchose-k7-v2-ultra-black-gold/71b853e93d40694e65fd4586208a7a09d1258b3ebf410a7ef9a7fd04b627f025.webp'
         WHEN 4 THEN 'products/mchose/mchose-k7-v2-ultra-white-gold/11acbe4ec07804f04f41821776e4279d8fde1a433cc11f961cd2a31f2dc7a272.webp'
         WHEN 5 THEN 'products/jinms/jinms-x7-ultra-black/01a15adf-f998-72a6-abfd-03e3e3665ce9.webp'
         WHEN 6 THEN 'products/atk/atk-a9-pro-max-white/2369b1fe9c43632aeddb4655bc77f8e018640de6e4429ec8f66ee611ca1f6ed7.webp'
         ELSE 'mouse-recommender/'||slug||'.webp' END,'image/webp',
       (CASE WHEN private_image THEN 'PRIVATE_PAYMENT_PROOF' ELSE 'PUBLIC_MEDIA' END)::security_class,
       1200,400,400
FROM mouse_fixture_products;

INSERT INTO products(id,brand_id,category_id,slug,name,status,description,primary_media_id)
SELECT ('33000000-0000-4000-8400-'||lpad(n::text,12,'0'))::uuid,
       (CASE WHEN n BETWEEN 2 AND 4 THEN '33000000-0000-4000-8000-000000000002'
             WHEN n=5 THEN '33000000-0000-4000-8000-000000000003'
             ELSE '33000000-0000-4000-8000-000000000001' END)::uuid,
       '33000000-0000-4000-8100-000000000001',slug,name,status::catalog_status,
       'Catálogo aislado para validar el recomendador de mouses.',
       ('33000000-0000-4000-8300-'||lpad(n::text,12,'0'))::uuid
FROM mouse_fixture_products;

INSERT INTO product_specifications(product_id,schema_id,schema_version,spec_values)
SELECT ('33000000-0000-4000-8400-'||lpad(n::text,12,'0'))::uuid,'33000000-0000-4000-8200-000000000001',1,specs
FROM mouse_fixture_products;

CREATE TEMP TABLE mouse_fixture_variants (
  n integer,
  p integer,
  sku text,
  title text,
  price integer,
  on_hand integer,
  reserved integer,
  allocated integer
) ON COMMIT DROP;

INSERT INTO mouse_fixture_variants VALUES
  (1,1,'ATK-A9-PLUS-2-0-BLACK','Negro',18900,4,0,0),
  (2,1,'ATK-A9-PLUS-2.0-WHITE','Blanco',19500,4,1,0),
  (3,1,'MOUSE-QA-SOLD-OUT','Azul',9900,2,1,1),
  (4,2,'MCHOSE-A7-V3-PRO-WHITE','Blanco',35900,3,0,0),
  (5,3,'MCHOSE-K7-V2-ULTRA-BLACK-GOLD','Negro / Dorado',39900,3,0,0),
  (6,4,'MCHOSE-K7-V2-ULTRA-WHITE-GOLD','Blanco / Dorado',39900,2,0,0),
  (7,5,'JINMS-X7-ULTRA-BLACK','Negro',15900,1,0,0),
  (8,6,'ATK-A9-PRO-MAX-WHITE','Blanco',28900,4,0,0),
  (9,7,'MOUSE-QA-ARCHIVED','Negro',9999,4,0,0),
  (10,8,'MOUSE-QA-PRIVATE','Negro',9997,1,0,0),
  (11,9,'MOUSE-QA-AMBIGUOUS-1','Negro',9996,1,0,0),
  (12,9,'MOUSE-QA-AMBIGUOUS-2','Negro',9995,0,0,0),
  (13,10,'MOUSE-QA-INCOMPLETE','Rojo',35000,1,0,0),
  (14,11,'MOUSE-QA-DRAFT','Negro',10000,1,0,0);

INSERT INTO product_variants(id,product_id,sku,title,price_cents,compare_at_price_cents,cost_cents,status,display_order,weight_grams)
SELECT ('33000000-0000-4000-8500-'||lpad(n::text,12,'0'))::uuid,
       ('33000000-0000-4000-8400-'||lpad(p::text,12,'0'))::uuid,sku,title,price,price+1000,20123,'ACTIVE',n,410
FROM mouse_fixture_variants;

INSERT INTO inventory_locations(id,code,name) VALUES
  ('33000000-0000-4000-8600-000000000001','LOC-LIM-PRINCIPAL','Almacén QA');
INSERT INTO inventory_items(id,variant_id,location_id,quantity_on_hand,quantity_reserved,quantity_allocated)
SELECT ('33000000-0000-4000-8700-'||lpad(n::text,12,'0'))::uuid,
       ('33000000-0000-4000-8500-'||lpad(n::text,12,'0'))::uuid,
       '33000000-0000-4000-8600-000000000001', on_hand, reserved, allocated
FROM mouse_fixture_variants;
COMMIT;
