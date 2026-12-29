import { randomUUID } from "node:crypto";
import { afterAll, expect, it } from "vitest";
import postgres from "postgres";
import { assertLocalDatabaseTarget } from "@/lib/admin/test-target-guard";
import { getMouseCatalog } from "@/lib/mouse-recommender/catalog";

const db = postgres(assertLocalDatabaseTarget(process.env.DATABASE_URL), { max: 1 });
const [
  newCategory,
  brand,
  product,
  archived,
  media,
  location,
  variant,
  duplicate,
  sibling,
  buried,
] = Array.from({ length: 10 }, () => randomUUID()) as [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
];
const slug = "mouse-qa-" + product;

afterAll(async () => {
  try {
    await db`delete from inventory_items where variant_id in ${db([variant, duplicate, sibling, buried])}`;
    await db`delete from products where id in ${db([product, archived])}`;
    await db`delete from inventory_locations where id = ${location}`;
    await db`delete from media_assets where id = ${media}`;
    await db`delete from brands where id = ${brand}`;
    await db`delete from categories where id = ${newCategory}`;
  } finally {
    await db.end();
  }
});

it("lee el precio, descuenta reservas y asignaciones y descarta archivados y enlaces ambiguos", async () => {
  await db.begin(async (tx) => {
    await tx`insert into categories(id,slug,name,status) values (${newCategory},'mouses','Mouses','PUBLISHED')
      on conflict (slug) do nothing`;
    await tx`insert into brands(id,slug,name,status) values (${brand},${slug},'Marca de prueba','PUBLISHED')`;
    await tx`insert into media_assets(id,object_key,mime_type,security_class,file_size_bytes,width,height)
      values (${media},${"test/" + slug + ".webp"},'image/webp','PUBLIC_MEDIA',1024,400,400)`;
    await tx`insert into products(id,category_id,brand_id,primary_media_id,slug,name,status)
      values
        (${product},(select id from categories where slug='mouses'),${brand},${media},${slug},'Mouse de prueba','PUBLISHED'),
        (${archived},(select id from categories where slug='mouses'),${brand},${media},${slug + "-archived"},'Archivado de prueba','ARCHIVED')`;
    await tx`insert into product_variants(id,product_id,sku,title,price_cents,compare_at_price_cents,cost_cents,status,weight_grams)
      values
        (${variant},${product},${variant},'Negro',18900,19900,5025,'ACTIVE',450),
        (${duplicate},${product},${duplicate},'Blanco',19500,19900,5025,'ACTIVE',450),
        (${sibling},${product},${sibling},'Blanco',19500,19900,5025,'ACTIVE',450),
        (${buried},${archived},${buried},'Negro',10000,19900,5025,'ACTIVE',450)`;
    await tx`insert into inventory_locations(id,code,name) values (${location},${"QA-" + location},'Sede de prueba')`;
    await tx`insert into inventory_items(id,variant_id,location_id,quantity_on_hand,quantity_reserved,quantity_allocated)
      values
        (${randomUUID()},${variant},${location},4,1,2),
        (${randomUUID()},${duplicate},${location},1,0,0),
        (${randomUUID()},${sibling},${location},0,0,0),
        (${randomUUID()},${buried},${location},4,0,0)`;
  });

  const read = async () =>
    (await getMouseCatalog()).offers.filter(({ href }) => href.includes(slug));
  const before = await read();
  expect(before).toHaveLength(1);
  expect(before[0]).toMatchObject({
    id: variant,
    inStock: true,
    priceCents: 18900,
    weight: null,
    shape: null,
    dimensions: null,
  });
  expect(before[0]?.href).toBe("/productos/" + slug + "?color=negro");
  expect(JSON.stringify(before)).not.toMatch(/costCents|5025|quantity/);

  await db`update product_variants set price_cents=17999 where id=${variant}`;
  expect((await read())[0]?.priceCents).toBe(17999);
  await db`update inventory_items set quantity_reserved=2 where variant_id=${variant}`;
  expect(await read()).toEqual([]);
  await db`update inventory_items set quantity_reserved=1 where variant_id=${variant}`;
  await db`update products set status='ARCHIVED' where id=${product}`;
  expect(await read()).toEqual([]);
});
