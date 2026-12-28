import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { assertLocalDatabaseTarget } from "../../src/lib/admin/test-target-guard";

const db = postgres(assertLocalDatabaseTarget(process.env.DATABASE_URL), { max: 1 });
const run = randomUUID().slice(0, 8);
const brand = randomUUID();
const location = randomUUID();
const insertedCategories: string[] = [];
const cases = [
  {
    name: "MCHOSE K7 V2 Ultra+",
    slug: "mchose-k7-v2-ultra",
    category: "mouses",
    variants: [
      {
        title: "Negro / Dorado",
        price: 39900,
        previous: 44900,
        onHand: 5,
        reserved: 0,
        color: "Negro / Dorado",
        sensor: "PAW3950",
      },
      {
        title: "White Gold",
        price: 41900,
        previous: null,
        onHand: 2,
        reserved: 2,
        color: "White Gold",
        sensor: "PAW3955",
      },
    ],
  },
  {
    name: "ATK A9 Plus 2.0",
    slug: "atk-a9-plus-2-0",
    category: "mouses",
    variants: [
      { title: "Blanco", price: 19500, onHand: 2, color: "Blanco" },
      { title: "Negro", price: 18900, onHand: 1, color: "Negro" },
    ],
  },
  {
    name: "X98 PRO",
    slug: "attack-shark-x98-pro",
    category: "teclados",
    variants: [
      { title: "Cheese White", price: 32900, onHand: 0, color: "Cheese White" },
      { title: "Pink", price: 34900, onHand: 3, color: "Pink" },
    ],
  },
  {
    name: "CM05",
    slug: "attack-shark-cm05",
    category: "mousepads",
    variants: [
      { title: "Black / XL", price: 32900, onHand: 0, color: "Black", size: "XL" },
      { title: "Black / L", price: 28900, onHand: 1, color: "Black", size: "L" },
    ],
  },
  {
    name: "Sky XSoft",
    slug: "atk-sky-xsoft",
    category: "mousepads",
    variants: [
      { title: "Negro", price: 12900, onHand: 0, color: "Negro" },
      { title: "Naranja", price: 12900, onHand: 0 },
    ],
  },
  {
    name: "Hero68 HE",
    slug: "jinms-hero68-he",
    category: "teclados",
    variants: [{ title: "Estándar", price: 41900, onHand: 0 }],
  },
  {
    name: "Producto archivado",
    slug: "archivado",
    category: "mouses",
    status: "ARCHIVED",
    variants: [{ title: "Archivar", price: 1000, onHand: 2 }],
  },
  {
    name: "Producto oculto",
    slug: "oculto",
    category: "mouses",
    status: "DRAFT",
    variants: [{ title: "Ocultar", price: 1000, onHand: 2 }],
  },
].map((product, n) => ({
  ...product,
  id: randomUUID(),
  path: "/productos/seo-" + run + "-" + product.slug,
  variants: product.variants.map((v, i) => ({
    ...v,
    id: randomUUID(),
    mediaId: randomUUID(),
    sku: "SEO-" + run + "-" + n + "-" + i,
    image: "products/seo-" + run + "-" + n + "-" + i + ".webp",
  })),
}));

test.beforeAll(async () => {
  await db.begin(async (tx) => {
    await tx`INSERT INTO brands (id,name,slug,status) VALUES (${brand},'Marca SEO aislada',${"seo-" + run},'PUBLISHED')`;
    await tx`INSERT INTO inventory_locations (id,code,name,is_active) VALUES (${location},${"seo-" + run},'SEO aislado',true)`;
    for (const product of cases) {
      const categoryId = randomUUID();
      const inserted =
        await tx`INSERT INTO categories (id,name,slug,status) VALUES (${categoryId},${product.category},${product.category},'PUBLISHED') ON CONFLICT (slug) DO NOTHING RETURNING id`;
      if (inserted.length) insertedCategories.push(categoryId);
      const [category] =
        await tx`SELECT id FROM categories WHERE slug=${product.category} AND status='PUBLISHED'`;
      expect(category).toBeDefined();
      const overrides = Object.fromEntries(
        product.variants.filter((v) => "sensor" in v).map((v) => [v.id, { sensor: v.sensor }])
      );
      await tx`INSERT INTO products (id,brand_id,category_id,name,slug,status,description,pdp_config)
        VALUES (${product.id},${brand},${category!.id},${product.name},${product.path.split("/").at(-1)!},${product.status ?? "PUBLISHED"}
        ,'Ejemplar aislado para validar datos estructurados.',${tx.json({ mouseSpecSettings: { variants: overrides } })})`;
      for (const [order, v] of product.variants.entries()) {
        const attrs = {
          ...("color" in v ? { color: v.color } : {}),
          ...("size" in v ? { size: v.size } : {}),
        };
        await tx`INSERT INTO product_variants (id,product_id,sku,title,price_cents,compare_at_price_cents,attributes,display_order)
          VALUES (${v.id},${product.id},${v.sku},${v.title},${v.price},${"previous" in v ? (v.previous ?? null) : null},${tx.json(attrs)},${order})`;
        await tx`INSERT INTO inventory_items (id,variant_id,location_id,quantity_on_hand,quantity_reserved,quantity_allocated,reorder_point)
          VALUES (${randomUUID()},${v.id},${location},${v.onHand},${"reserved" in v ? (v.reserved ?? 0) : 0},0,0)`;
        await tx`INSERT INTO media_assets (id,object_key,security_class,media_type,mime_type,file_size_bytes,width,height)
          VALUES (${v.mediaId},${v.image},'PUBLIC_MEDIA','IMAGE','image/webp',1000,800,800)`;
        await tx`INSERT INTO product_media (id,product_id,variant_id,media_asset_id,display_order)
          VALUES (${randomUUID()},${product.id},${v.id},${v.mediaId},${order})`;
      }
    }
  });
});

test.afterAll(async () => {
  await db.begin(async (tx) => {
    await tx`DELETE FROM inventory_items WHERE location_id=${location}`;
    await tx`DELETE FROM products WHERE brand_id=${brand}`;
    await tx`DELETE FROM media_assets WHERE id in ${tx(cases.flatMap((p) => p.variants.map((v) => v.mediaId)))}`;
    if (insertedCategories.length)
      await tx`DELETE FROM categories WHERE id in ${tx(insertedCategories)}`;
    await tx`DELETE FROM brands WHERE id=${brand}`;
    await tx`DELETE FROM inventory_locations WHERE id=${location}`;
  });
  await db.end();
});

test("sirve ofertas, variantes y datos comerciales coherentes sin JavaScript", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({
    javaScriptEnabled: false,
    baseURL: process.env.PLAYWRIGHT_TEST_BASE_URL,
  });
  const page = await context.newPage();
  try {
    for (const product of cases.filter((p) => !p.status)) {
      for (const [i, v] of product.variants.entries()) {
        const slug = v.title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "");
        const path = i === 0 ? product.path : product.path + "?color=" + slug;
        const response = await page.goto(path);
        expect(response?.status(), path).toBe(200);
        const breadcrumb = page.getByRole("navigation", { name: "Ruta de navegación" });
        await expect(breadcrumb.locator(`a[href="/categorias/${product.category}"]`)).toBeVisible();
        await expect(breadcrumb.locator('[aria-current="page"]')).toHaveText(product.name);
        await expect(page.getByTestId("variant-sku")).toContainText(v.sku);
        await expect(page.getByTestId("selling-price")).toHaveText(
          "S/ " + (v.price / 100).toFixed(2)
        );
        if ("previous" in v && v.previous) {
          await expect(page.getByTestId("compare-at-price")).toHaveText(
            "S/ " + (v.previous / 100).toFixed(2)
          );
        }
        const purchasable = v.onHand - ("reserved" in v ? (v.reserved ?? 0) : 0) > 0;
        await expect(
          page.getByTestId(purchasable ? "pdp-add-to-cart-button" : "pdp-stock-inquiry-button")
        ).toBeVisible();
        const image = page.getByTestId("gallery-main-stage").locator("img");
        await expect(image).toHaveAttribute("src", new RegExp(v.image.replace(".", "\\.")));
        const raw = await page.locator('script[type="application/ld+json"]').first().textContent();
        const entity = JSON.parse(raw!)["@graph"][0];
        const offer =
          entity["@type"] === "ProductGroup"
            ? entity.hasVariant.find((entry: { sku: string }) => entry.sku === v.sku)
            : entity;
        expect(entity["@type"]).toBe(
          product.variants.length > 1 && product.slug !== "atk-sky-xsoft"
            ? "ProductGroup"
            : "Product"
        );
        expect(offer).toMatchObject({
          sku: v.sku,
          image: expect.stringContaining(v.image),
          offers: {
            price: (v.price / 100).toFixed(2),
            priceCurrency: "PEN",
            availability: "https://schema.org/" + (purchasable ? "InStock" : "OutOfStock"),
          },
        });
        if ("sensor" in v) await expect(page.getByTestId("pdp-spec-grid")).toContainText(v.sensor);
        if (product.slug === "mchose-k7-v2-ultra" && i === 1) {
          await writeFile(
            test.info().outputPath("ejemplo-k7.json"),
            JSON.stringify(entity, null, 2)
          );
          await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
            "href",
            new RegExp(product.path + "$")
          );
          const regular = await page.goto(product.path);
          expect(regular?.status()).toBe(200);
          await expect(page.getByTestId("variant-sku")).toContainText(product.variants[0]!.sku);
        }
      }
    }
    for (const product of cases.filter((p) => p.status)) {
      const hidden = await page.goto(product.path);
      expect(hidden?.status()).toBe(404);
      await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(0);
    }
  } finally {
    await context.close();
  }
});
