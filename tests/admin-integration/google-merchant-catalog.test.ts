import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { afterAll, expect, it } from "vitest";
import { assertLocalDatabaseTarget } from "@/lib/admin/test-target-guard";
import { readGoogleMerchantCatalog } from "@/lib/merchant/google-catalog";
import { buildGoogleMerchantRss } from "@/lib/merchant/google-rss";

const sql = postgres(assertLocalDatabaseTarget(process.env.DATABASE_URL));
const suffix = randomUUID();
const [brand, draftBrand, category, draftCategory] = [
  randomUUID(),
  randomUUID(),
  randomUUID(),
  randomUUID(),
] as const;
const [published, archived, draft, hiddenBrand, hiddenCategory, noPublicImage] = [
  randomUUID(),
  randomUUID(),
  randomUUID(),
  randomUUID(),
  randomUUID(),
  randomUUID(),
] as const;
const productIds: string[] = [
  published,
  archived,
  draft,
  hiddenBrand,
  hiddenCategory,
  noPublicImage,
];
const [inStock, outOfStock, inactive] = [randomUUID(), randomUUID(), randomUUID()] as const;
const [location, secondaryLocation, publicImage, privateImage] = [
  randomUUID(),
  randomUUID(),
  randomUUID(),
  randomUUID(),
] as const;
const productSlug = (id: string) => "merchant-" + id;
const publicKey = "products/merchant-test/" + publicImage + ".webp";
const privateKey = "private-merchant-test/" + privateImage + ".webp";

afterAll(async () => {
  try {
    await sql`delete from inventory_items where variant_id in ${sql([inStock, outOfStock])}`;
    await sql`delete from products where id in ${sql(productIds)}`;
    await sql`delete from inventory_locations where id in ${sql([location, secondaryLocation])}`;
    await sql`delete from media_assets where id in ${sql([publicImage, privateImage])}`;
    await sql`delete from brands where id in ${sql([brand, draftBrand])}`;
    await sql`delete from categories where id in ${sql([category, draftCategory])}`;
  } finally {
    await sql.end();
  }
});

it("obtiene una sola proyección pública consistente con precios, stock y permisos de PostgreSQL", async () => {
  await sql.begin(async (transaction) => {
    await transaction`insert into brands (id, name, slug, status) values
      (${brand}, ${"Marca " + brand}, ${productSlug(brand)}, 'PUBLISHED'),
      (${draftBrand}, ${"Marca " + draftBrand}, ${productSlug(draftBrand)}, 'DRAFT')`;
    await transaction`insert into categories (id, name, slug, status) values
      (${category}, 'Mouses', ${productSlug(category)}, 'PUBLISHED'),
      (${draftCategory}, 'Oculta', ${productSlug(draftCategory)}, 'DRAFT')`;
    await transaction`insert into media_assets
      (id, object_key, mime_type, file_size_bytes, security_class, width, height) values
      (${publicImage}, ${publicKey}, 'image/webp', 1000, 'PUBLIC_MEDIA', 800, 800),
      (${privateImage}, ${privateKey}, 'image/webp', 1000, 'PRIVATE_PAYMENT_PROOF', 800, 800)`;
    await transaction`insert into products
      (id, brand_id, category_id, name, slug, status, primary_media_id) values
      (${published}, ${brand}, ${category}, 'Mouse visible', ${productSlug(published)}, 'PUBLISHED', ${publicImage}),
      (${archived}, ${brand}, ${category}, 'Mouse archivado', ${productSlug(archived)}, 'ARCHIVED', ${publicImage}),
      (${draft}, ${brand}, ${category}, 'Mouse borrador', ${productSlug(draft)}, 'DRAFT', ${publicImage}),
      (${hiddenBrand}, ${draftBrand}, ${category}, 'Marca oculta', ${productSlug(hiddenBrand)}, 'PUBLISHED', ${publicImage}),
      (${hiddenCategory}, ${brand}, ${draftCategory}, 'Categoría oculta', ${productSlug(hiddenCategory)}, 'PUBLISHED', ${publicImage}),
      (${noPublicImage}, ${brand}, ${category}, 'Sin imagen pública', ${productSlug(noPublicImage)}, 'PUBLISHED', ${privateImage})`;
    const variants = [
      { id: inStock, parent: published, title: "Negro", status: "ACTIVE" },
      { id: outOfStock, parent: published, title: "White Gold", status: "ACTIVE" },
      { id: inactive, parent: published, title: "Negro", status: "INACTIVE" },
      ...productIds
        .slice(1)
        .map((parent) => ({ id: randomUUID(), parent, title: "Negro", status: "ACTIVE" })),
    ];
    for (const [index, { id, parent, title, status }] of variants.entries()) {
      await transaction`insert into product_variants
        (id, product_id, sku, title, price_cents, compare_at_price_cents, cost_cents, status, display_order)
        values (${id}, ${parent}, ${"SKU-" + id}, ${title}, 10599, 13000, 876532,
          ${status}, ${index})`;
    }
    await transaction`insert into inventory_locations (id, code, name) values
      (${location}, ${"A-" + suffix}, 'Sede de prueba'), (${secondaryLocation}, ${"B-" + suffix}, 'Segunda sede')`;
    await transaction`insert into inventory_items
      (id, variant_id, location_id, quantity_on_hand, quantity_reserved, quantity_allocated) values
      (${randomUUID()}, ${inStock}, ${location}, 8, 5, 2),
      (${randomUUID()}, ${inStock}, ${secondaryLocation}, 2, 1, 0),
      (${randomUUID()}, ${outOfStock}, ${location}, 3, 1, 2)`;
    await transaction`insert into product_variant_merchant_details (variant_id, verified_gtin, verified_mpn)
      values (${inStock}, '4006381333931', 'FABRICANTE-01')`;
  });

  const selectFixture = async () =>
    (await readGoogleMerchantCatalog()).filter(({ id }) => productIds.includes(id));
  const snapshot = await selectFixture();
  const visible = snapshot.find(({ id }) => id === published);
  expect(visible?.variants.map(({ id, availableUnits }) => [id, availableUnits])).toEqual([
    [inStock, 2],
    [outOfStock, 0],
  ]);
  expect(snapshot.map(({ id }) => id).sort()).toEqual([published, noPublicImage].sort());
  const result = buildGoogleMerchantRss(snapshot);
  expect(result.coverage).toEqual({ activeVariants: 3, includedProducts: 1, items: 2 });
  expect(result.xml).toContain("?color=white-gold");
  expect(result.xml).toContain("105.99 PEN");
  expect(result.xml).toContain("<g:availability>out_of_stock</g:availability>");
  expect(result.xml).toContain("<g:gtin>4006381333931</g:gtin>");
  expect(result.xml).toContain("<g:mpn>FABRICANTE-01</g:mpn>");
  expect(result.xml).not.toMatch(/private-merchant-test|8765\.32|130\.00/);

  const [permissions] = await sql`select relrowsecurity as rls,
    has_table_privilege('anon', 'product_variant_merchant_details', 'SELECT') as anon,
    has_table_privilege('authenticated', 'product_variant_merchant_details', 'SELECT') as authenticated,
    has_table_privilege('service_role', 'product_variant_merchant_details', 'SELECT') as service_role
    from pg_class where oid = 'public.product_variant_merchant_details'::regclass`;
  expect(permissions).toEqual({
    rls: true,
    anon: false,
    authenticated: false,
    service_role: false,
  });

  await sql`update product_variants set price_cents=9900 where id=${inStock}`;
  await sql`update inventory_items set quantity_on_hand=quantity_reserved+quantity_allocated
    where variant_id=${inStock}`;
  const updated = buildGoogleMerchantRss(await selectFixture());
  expect(updated.xml).toContain("99.00 PEN");
  expect(updated.xml).not.toContain("<g:availability>in_stock</g:availability>");
  expect(updated.etag).not.toBe(result.etag);
});
