import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { afterAll, expect, it } from "vitest";
import { assertLocalDatabaseTarget } from "@/lib/admin/test-target-guard";
import { PostgresCatalogDiscoveryReader } from "@/lib/catalog/postgres-reader";
import type { DiscoveryFilterState } from "@/lib/catalog/types";

const sql = postgres(assertLocalDatabaseTarget(process.env.DATABASE_URL), { max: 1 });
const brand = randomUUID();
const category = randomUUID();
const location = randomUUID();
const secondaryLocation = randomUUID();
const availableImage = randomUUID();
const soldOutImage = randomUUID();
const availableImageKey = `products/qa/${availableImage}.webp`;
const soldOutImageKey = `products/qa/${soldOutImage}.webp`;
const fixtures = [
  { id: randomUUID(), variant: randomUUID(), price: 15000, onHand: 6, reserved: 1, allocated: 2 },
  { id: randomUUID(), variant: randomUUID(), price: 10000, onHand: 4, reserved: 2, allocated: 2 },
  { id: randomUUID(), variant: randomUUID(), price: 11000, onHand: 0, reserved: 0, allocated: 0 },
] as const;
const [sellable, , inactiveOnly] = fixtures;
const ids = fixtures.map(({ id }) => id);
const filter: DiscoveryFilterState = {
  brands: [],
  categories: [],
  price: { minCents: null, maxCents: null },
  technical: {},
  sort: null,
  page: 1,
};

afterAll(async () => {
  try {
    await sql.begin(async (tx) => {
      await tx`delete from inventory_items where location_id in ${tx([location, secondaryLocation])}`;
      await tx`delete from products where id in ${tx(ids)}`;
      await tx`delete from media_assets where id in ${tx([availableImage, soldOutImage])}`;
      await tx`delete from inventory_locations where id in ${tx([location, secondaryLocation])}`;
      await tx`delete from brands where id=${brand}`;
      await tx`delete from categories where id=${category}`;
    });
  } finally {
    await sql.end();
  }
});

it("orders the complete brand and category result by matching sellable stock, then paginates", async () => {
  await sql.begin(async (tx) => {
    await tx`insert into brands(id,name,slug,status) values (${brand},${brand},${brand},'PUBLISHED')`;
    await tx`insert into categories(id,name,slug,status) values (${category},${category},${category},'PUBLISHED')`;
    await tx`insert into inventory_locations(id,code,name) values
      (${location},${location},'SEO'),(${secondaryLocation},${secondaryLocation},'SEO 2')`;
    for (const [index, item] of fixtures.entries()) {
      await tx`insert into products(id,brand_id,category_id,name,slug,status,created_at) values
        (${item.id},${brand},${category},'SEO',${item.id},'PUBLISHED',
        (timestamp '2020-01-01' + ${index}::int * interval '1 day'))`;
      await tx`insert into product_variants(id,product_id,sku,title,price_cents)
        values (${item.variant},${item.id},${item.variant},'Normal',${item.price})`;
      await tx`insert into inventory_items(id,variant_id,location_id,quantity_on_hand,
        quantity_reserved,quantity_allocated) values (${randomUUID()},${item.variant},${location},
        ${item.onHand},${item.reserved},${item.allocated})`;
    }
    const inactive = randomUUID();
    await tx`insert into product_variants(id,product_id,sku,title,price_cents,status)
      values (${inactive},${inactiveOnly.id},${inactive},'Inactiva',11000,'INACTIVE')`;
    await tx`insert into inventory_items(id,variant_id,location_id,quantity_on_hand)
      values (${randomUUID()},${inactive},${secondaryLocation},10)`;
    const cheap = randomUUID();
    const samePriceWithoutStock = randomUUID();
    await tx`insert into product_variants(id,product_id,sku,title,price_cents,compare_at_price_cents)
      values (${cheap},${sellable.id},${cheap},'Otra variante agotada',5500,7900),
      (${samePriceWithoutStock},${sellable.id},${samePriceWithoutStock},'Mismo precio agotado',15000,19000)`;
    await tx`insert into media_assets(id,object_key,mime_type,security_class,file_size_bytes)
      values (${availableImage},${availableImageKey},'image/webp','PUBLIC_MEDIA',900),
      (${soldOutImage},${soldOutImageKey},'image/webp','PUBLIC_MEDIA',900)`;
    await tx`insert into product_media(id,product_id,variant_id,media_asset_id)
      values (${randomUUID()},${sellable.id},${sellable.variant},${availableImage}),
      (${randomUUID()},${sellable.id},${cheap},${soldOutImage})`;
  });

  const reader = new PostgresCatalogDiscoveryReader();
  const page = { page: 1, pageSize: 1, highlightSellableStock: true };
  for (const list of [
    reader.getPublishedProductsByCategory.bind(reader, category),
    reader.getPublishedProductsByBrand.bind(reader, brand),
  ]) {
    const first = await list(page, filter);
    expect(first).toMatchObject({
      totalItems: 3,
      totalPages: 3,
      items: [
        {
          id: sellable.id,
          hasSellableStock: true,
          startingPriceCents: 15000,
          compareAtPriceCents: null,
        },
      ],
    });
    const second = await list({ ...page, page: 2 }, filter);
    const third = await list({ ...page, page: 3 }, filter);
    expect(new Set([first.items[0]?.id, second.items[0]?.id, third.items[0]?.id])).toEqual(
      new Set(ids)
    );
    expect([...second.items, ...third.items].every((item) => item.hasSellableStock === false)).toBe(
      true
    );

    const byPrice = await list(page, { ...filter, sort: "precio-mayor" });
    expect(byPrice.items[0]).toMatchObject({ id: sellable.id, startingPriceCents: 15000 });
    const affordable = await list(page, { ...filter, price: { minCents: null, maxCents: 6000 } });
    expect(affordable.totalItems).toBe(1);
    expect(affordable.items[0]).toMatchObject({
      id: sellable.id,
      hasSellableStock: false,
      hasStockOutsidePrice: true,
      startingPriceCents: 5500,
      compareAtPriceCents: 7900,
      gallery: [{ objectKey: soldOutImageKey }],
    });
    const stockFilter = { ...filter, inStockOnly: true };
    expect(await list(page, stockFilter)).toMatchObject({
      totalItems: 1,
      totalPages: 1,
      items: [
        {
          id: sellable.id,
          startingPriceCents: 15000,
          gallery: [{ objectKey: availableImageKey }],
          offerVariant: { title: "Normal", selection: "normal" },
        },
      ],
    });
    expect(
      await list(page, { ...stockFilter, price: { minCents: null, maxCents: 6000 } })
    ).toMatchObject({ totalItems: 0, items: [] });
  }
  expect(
    (await reader.getPublishedProductsByBrand(brand, { page: 1, pageSize: 1 })).items[0]
      ?.hasSellableStock
  ).toBe(false);

  const stockFilter = { ...filter, inStockOnly: true, brands: [brand] };
  const listing = () => reader.getPublishedProductsByBrand(brand, page, stockFilter);
  await sql`update inventory_items set quantity_allocated = 5
    where variant_id = ${sellable.variant} and location_id = ${location}`;
  expect(await listing()).toMatchObject({ totalItems: 0, items: [] });
  await sql`update inventory_items set quantity_on_hand = 7
    where variant_id = ${sellable.variant} and location_id = ${location}`;
  expect(await listing()).toMatchObject({ totalItems: 1, items: [{ id: sellable.id }] });
  expect(
    await reader.getShowcaseProducts(2, {
      inStockOnly: true,
      productSlugs: [inactiveOnly.id, sellable.id],
    })
  ).toMatchObject([{ id: sellable.id }]);
});
