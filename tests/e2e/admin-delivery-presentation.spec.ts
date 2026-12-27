import { expect, test, type Page } from "@playwright/test";
import { createServerClient } from "@supabase/ssr";
import postgres from "postgres";
import {
  assertLocalDatabaseTarget,
  assertLocalSupabaseApiTarget,
} from "../../src/lib/admin/test-target-guard";
import {
  ADMIN_E2E_PASSWORD,
  ADMIN_E2E_PRODUCT_FIXTURES,
  ADMIN_E2E_USERS,
} from "./helpers/admin-fixtures";

const sql = postgres(assertLocalDatabaseTarget(process.env.DATABASE_URL), { max: 1 });
const api = assertLocalSupabaseApiTarget(process.env.NEXT_PUBLIC_SUPABASE_URL);
const product = ADMIN_E2E_PRODUCT_FIXTURES.publishableProduct;
const configCode = "GP_DELIVERY_PRESENTATION";
const inventoryId = "018f0018-0000-7000-8000-000000000001";
const checkoutCodes = ["GP_SCHEDULED", "GP_PROVINCES", "GP_PICKUP"];
let previous: { code: string; is_active: boolean; checkout_policy: postgres.JSONValue }[] = [];
let priorProductStatus: string;

test.beforeAll(async () => {
  previous =
    await sql`SELECT code, is_active, checkout_policy FROM shipping_methods WHERE code IN ${sql(checkoutCodes)}`;
  expect(previous).toHaveLength(3);
  expect(await sql`SELECT 1 FROM shipping_methods WHERE code = ${configCode}`).toHaveLength(0);
  const [fixture] = await sql`SELECT status FROM products WHERE id = ${product.id}`;
  expect(fixture).toBeDefined();
  priorProductStatus = fixture!.status;
  await sql`UPDATE products SET status = 'PUBLISHED' WHERE id = ${product.id}`;
  const inventory =
    await sql`INSERT INTO inventory_items (id, variant_id, location_id, quantity_on_hand, quantity_reserved, quantity_allocated, reorder_point, updated_at)
    SELECT ${inventoryId}, ${product.variantId}, id, 5, 0, 0, 0, NOW() FROM inventory_locations WHERE code = 'ADMIN_E2E_LOCATION' RETURNING id`;
  expect(inventory).toHaveLength(1);
  await sql`UPDATE shipping_methods SET is_active = (code = 'GP_SCHEDULED') WHERE code IN ${sql(checkoutCodes)}`;
});

test.afterAll(async () => {
  if (priorProductStatus) {
    await sql`UPDATE products SET status = ${priorProductStatus} WHERE id = ${product.id}`;
    await sql`DELETE FROM inventory_items WHERE id = ${inventoryId}`;
    for (const row of previous) {
      await sql`UPDATE shipping_methods SET is_active = ${row.is_active} WHERE code = ${row.code}`;
    }
    await sql`DELETE FROM audit_events WHERE action = 'DELIVERY_PRESENTATION_UPDATED' AND target_id = (SELECT id::text FROM shipping_methods WHERE code = ${configCode})`;
    await sql`DELETE FROM shipping_methods WHERE code = ${configCode}`;
  }
  await sql.end();
});

async function login(page: Page, baseURL: string, email: string) {
  const cookies: { name: string; value: string }[] = [];
  const client = createServerClient(api, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => [],
      setAll: (items) => {
        cookies.push(...items);
      },
    },
  });
  const { error } = await client.auth.signInWithPassword({ email, password: ADMIN_E2E_PASSWORD });
  expect(error).toBeNull();
  await page
    .context()
    .addCookies(cookies.map(({ name, value }) => ({ name, value, url: baseURL })));
}

async function capture(page: Page, path: string) {
  await page.screenshot({ path, animations: "disabled", style: "nextjs-portal { display: none }" });
}

test("publica modalidades editables en la ficha y conserva el flujo comercial", async ({
  page,
  baseURL,
}, info) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await login(page, baseURL!, ADMIN_E2E_USERS.superadmin.email);
  await page.goto("/admin/entregas");
  const express = page.getByTestId("delivery-mode-EXPRESS");
  await express.locator("summary").click();
  await expect(express.getByLabel("Costo para coordinar por WhatsApp")).toHaveValue("carrier");
  await express
    .getByLabel("Descripción breve")
    .fill("Motorizado elegido por el cliente, previa coordinación.");
  await express.getByLabel("Orden de visualización").fill("3");
  await express.getByRole("button", { name: "Guardar modalidad" }).click();
  await expect(express.getByRole("status")).toHaveText("Modalidad guardada.");
  await capture(page, info.outputPath("entregas-admin-1440.png"));
  await page.setViewportSize({ width: 390, height: 940 });
  await express.scrollIntoViewIfNeeded();
  await capture(page, info.outputPath("entregas-admin-390.png"));
  await page.setViewportSize({ width: 1440, height: 1000 });

  const pickup = page.getByTestId("delivery-mode-PICKUP");
  await pickup.locator("summary").click();
  await pickup.getByLabel("Nombre", { exact: true }).fill("Recojo coordinado de prueba");
  await pickup.getByLabel("Orden de visualización").fill("1");
  await pickup.getByLabel("Modalidad activa").check();
  await pickup.getByLabel("Recomendada", { exact: true }).check();
  await pickup.getByRole("button", { name: "Guardar modalidad" }).click();
  await expect(pickup.getByRole("status")).toHaveText("Modalidad guardada.");
  await page.reload();
  const savedPickup = page
    .locator("details")
    .filter({ has: page.locator("summary", { hasText: /^Recojo coordinado de prueba$/ }) });
  await savedPickup.locator("summary").click();
  await expect(savedPickup.getByLabel("Modalidad activa")).toBeChecked();
  await expect(savedPickup.getByLabel("Recomendada", { exact: true })).toBeChecked();
  await expect(savedPickup.getByLabel("Orden de visualización")).toHaveValue("1");

  await page.route("**/media/products/test-e2e-public-asset*.webp", (route) =>
    route.fulfill({ path: "public/media/mega-menu/angulo-1.webp" })
  );
  const detail = "/productos/" + product.slug;
  const html = await (await page.request.get(detail)).text();
  expect(html).toContain("Envíos y entregas");
  expect(html).toContain("Motorizado elegido por el cliente, previa coordinación.");
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 940 });
    await page.goto(detail);
    const section = page.getByRole("region", { name: "Envíos y entregas" });
    await section.locator(":scope > details > summary").click();
    const radios = section.getByRole("radio");
    await expect(radios).toHaveCount(3);
    await expect(radios.first()).toBeChecked();
    await expect(radios.first()).toHaveAccessibleName(/Recojo coordinado de prueba/);
    await expect(radios.nth(1)).toHaveAccessibleName(/Delivery programado/);
    await expect(radios.nth(2)).toHaveAccessibleName(/Delivery Express/);
    await radios.nth(2).check();
    const buy = page.getByTestId("pdp-whatsapp-button");
    await expect(buy).toHaveAttribute("href", /Modalidad%20de%20entrega%3A%20Delivery%20Express/);
    const message = new URL((await buy.getAttribute("href"))!).searchParams.get("text");
    expect(message).toMatch(/Precio unitario:/);
    expect(message).not.toMatch(/importe de envío|costo del transporte|total/i);
    await expect(section.getByText("Pago directo al transportista")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    ).toBe(true);
    await section.scrollIntoViewIfNeeded();
    await capture(page, info.outputPath("entregas-ficha-" + width + ".png"));
  }

  await page.goto("/admin/entregas");
  await express.locator("summary").click();
  await express.getByLabel("Modalidad activa").uncheck();
  await express.getByRole("button", { name: "Guardar modalidad" }).click();
  await expect(express.getByRole("status")).toHaveText("Modalidad guardada.");
  await page.goto(detail);
  await expect(page.getByRole("region", { name: "Envíos y entregas" })).not.toContainText(
    "Delivery Express"
  );

  const policies =
    await sql`SELECT code, checkout_policy FROM shipping_methods WHERE code IN ${sql(checkoutCodes)} ORDER BY code`;
  expect(policies).toEqual(
    previous
      .map(({ code, checkout_policy }) => ({ code, checkout_policy }))
      .sort((a, b) => a.code.localeCompare(b.code))
  );
  const [stored] =
    await sql`SELECT is_active, base_price_cents FROM shipping_methods WHERE code = ${configCode}`;
  expect(stored).toEqual({ is_active: false, base_price_cents: 0 });
});

test("impide acceder a Entregas a un operador sin permiso", async ({ page, baseURL }) => {
  await login(page, baseURL!, ADMIN_E2E_USERS.catalog.email);
  await page.goto("/admin/entregas");
  await expect(page.getByRole("heading", { name: "Entregas y tarifario" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Acceso no autorizado" })).toBeVisible();
});
