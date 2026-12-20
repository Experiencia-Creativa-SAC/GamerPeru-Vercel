import { expect, test, type Page } from "@playwright/test";
import { createServerClient } from "@supabase/ssr";
import { join } from "node:path";
import postgres from "postgres";
import {
  assertLocalDatabaseTarget,
  assertLocalSupabaseApiTarget,
} from "../../src/lib/admin/test-target-guard";
import {
  mediaFixtureNames,
  seedHomeImageUses,
  seedMediaLibraryFixtures,
} from "../fixtures/admin-media-library";
import { ADMIN_E2E_PASSWORD, ADMIN_E2E_USERS } from "./helpers/admin-fixtures";

const sql = postgres(assertLocalDatabaseTarget(process.env.DATABASE_URL), { max: 2 });
const supabase = assertLocalSupabaseApiTarget(process.env.NEXT_PUBLIC_SUPABASE_URL);
let fixture: Awaited<ReturnType<typeof seedMediaLibraryFixtures>>;

test.beforeAll(async () => {
  fixture = await seedMediaLibraryFixtures(sql);
});
test.afterAll(async () => {
  await fixture?.cleanup();
  await sql.end();
});

async function login(page: Page, baseURL: string, email = ADMIN_E2E_USERS.superadmin.email) {
  const cookies: { name: string; value: string }[] = [];
  const client = createServerClient(supabase, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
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

async function deliverFixtures(page: Page) {
  await page.route("**/media/library/images/**", async (route) => {
    const key = new URL(route.request().url()).pathname.split("/").at(-1);
    const asset = fixture.assets.findIndex((row) => row.object_key.endsWith("/" + key));
    if (asset < 0) return route.fulfill({ status: 404, body: "Fixture ausente" });
    const angle = (asset % 3) + 1;
    return route.fulfill({
      path: "public/media/mega-menu/angulo-" + angle + (asset % 2 === 0 ? ".png" : ".webp"),
    });
  });
  // The local site uses an intercepted CDN. A transformed request counts as a regression.
  const transforms: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      url.hostname === "imagedelivery.net" ||
      /^\/(?:cdn-cgi\/(?:image|media)|_next\/image)(?:\/|$)/.test(url.pathname)
    )
      transforms.push(url.pathname);
  });
  return transforms;
}

async function capture(page: Page, file: string) {
  const folder = process.env.MEDIA_LIBRARY_SCREENSHOTS;
  if (!folder) return;
  await page
    .locator('img[src*="/library/images/"]')
    .first()
    .evaluate(async (image) => {
      await (image as HTMLImageElement).decode();
    });
  await page.screenshot({
    path: join(folder, file),
    animations: "disabled",
    style: "nextjs-portal { display: none }",
  });
}

async function openImages(page: Page, index = 0) {
  await page.goto("/admin/products/" + fixture.catalog[index]!.id + "#imagenes");
  const step = page.getByTestId("section-nav-imagenes");
  await step.waitFor();
  if ((await step.getAttribute("aria-expanded")) !== "true") await step.click();
  await expect(page.getByTestId("section-media")).toBeVisible();
}

function assetName(index: number) {
  return fixture.assets[index]!.object_key.split("/").at(-1)!;
}

test("biblioteca en escritorio y móvil con filtros, paginación, usos y miniaturas diferidas", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(90000);
  await login(page, baseURL!);
  const transforms = await deliverFixtures(page);
  await page.goto("/admin/multimedia", { waitUntil: "networkidle" });
  await expect(page.getByRole("link", { name: "Multimedia", exact: true })).toBeVisible();
  await page.getByRole("searchbox", { name: "Nombre de archivo" }).fill(fixture.prefix);
  await page.getByRole("button", { name: "Aplicar filtros" }).click();
  const images = page.getByRole("list", { name: "Imágenes" });
  await expect(images.locator(":scope > li")).toHaveCount(24);
  await expect(images.locator("img").first()).toHaveAttribute("loading", "lazy");
  await expect(images.locator(":scope > li").first()).toContainText(assetName(25));
  await expect(images.getByText(fixture.proof.object_key)).toHaveCount(0);
  await expect(images.getByRole("link", { name: /Abrir original/ }).first()).toHaveAttribute(
    "href",
    "/media/" + fixture.assets[25]!.object_key
  );
  await capture(page, "multimedia-escritorio.png");
  await images.getByRole("button", { name: "Ver usos" }).click();
  await expect(images.getByRole("link", { name: fixture.catalog[0]!.name })).toBeVisible();
  await expect(images.getByText("Principal", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Lista", exact: true }).click();
  await expect(page.getByRole("button", { name: "Lista", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  await capture(page, "multimedia-lista.png");
  await page.getByRole("button", { name: "Siguiente", exact: true }).click();
  await expect(images.locator(":scope > li")).toHaveCount(2);
  await expect(images.getByText(assetName(0), { exact: true })).toBeVisible();
  await page.getByLabel("Formato").selectOption("image/webp");
  await page.getByLabel("Desde").fill("2026-07-02");
  await page.getByLabel("Hasta").fill("2026-07-05");
  await page.getByLabel("Asignación").selectOption("unassigned");
  await page.getByLabel("Ordenar por").selectOption("largest");
  await page.getByRole("button", { name: "Aplicar filtros" }).click();
  await expect(images.locator(":scope > li")).toHaveCount(2);
  await expect(images.locator(":scope > li").first()).toContainText(assetName(3));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Cuadrícula" }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await capture(page, "multimedia-movil.png");
  expect(transforms).toEqual([]);
});

test("asocia imágenes con teclado, conserva la selección al recargar y reutiliza en una variante sin duplicar", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(90000);
  await login(page, baseURL!);
  const transforms = await deliverFixtures(page);
  await openImages(page);
  const trigger = () => page.getByRole("button", { name: "Elegir de la biblioteca" });
  await trigger().click();
  const picker = page.getByRole("dialog", { name: "Elegir de la biblioteca" });
  await expect(picker.getByRole("searchbox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
  await expect(trigger()).toBeFocused();

  const choose = async (selections: number[]) => {
    await trigger().click();
    const search = picker.getByRole("searchbox", { name: "Nombre de archivo" });
    await search.fill(fixture.prefix + "-" + mediaFixtureNames[selections[0]!]);
    const searchButton = picker.getByRole("button", { name: "Buscar", exact: true });
    await expect(searchButton).toBeEnabled();
    await searchButton.click();
    await expect(
      picker.getByRole("checkbox", { name: assetName(selections[0]!), exact: true })
    ).toBeVisible();
    for (const index of selections) {
      const option = picker.getByRole("checkbox", { name: assetName(index), exact: true });
      await option.focus();
      await option.press("Space");
      await expect(option).toBeChecked();
    }
  };
  await choose([0, 13]);
  await capture(page, "multimedia-selector.png");
  await picker.getByRole("button", { name: "Usar imágenes", exact: true }).click();
  await expect(picker).toHaveCount(0);
  const links =
    await sql`select id, media_asset_id from product_media where product_id = ${fixture.catalog[0]!.id} order by display_order`;
  expect(links.map((link) => link.media_asset_id)).toEqual([
    fixture.assets[0]!.id,
    fixture.assets[13]!.id,
  ]);

  await openImages(page);
  await expect(page.getByTestId("media-card-" + links[0]!.id)).toBeVisible();
  await trigger().click();
  await picker.getByRole("searchbox").fill(assetName(0));
  await picker.getByRole("button", { name: "Buscar", exact: true }).click();
  await expect(picker.getByRole("checkbox", { name: assetName(0), exact: true })).toBeDisabled();
  await page.keyboard.press("Escape");

  await page.setViewportSize({ width: 390, height: 844 });
  await openImages(page, 1);
  await page.getByLabel("Destino de las imágenes").selectOption(fixture.variants[1]!.id);
  await choose([0]);
  expect(await picker.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(
    true
  );
  await capture(page, "multimedia-selector-movil.png");
  await picker.getByRole("button", { name: "Usar imagen", exact: true }).click();
  await expect(picker).toHaveCount(0);
  const [variantLink] =
    await sql`select id, variant_id from product_media where product_id = ${fixture.catalog[1]!.id} and media_asset_id = ${fixture.assets[0]!.id}`;
  expect(variantLink?.variant_id).toBe(fixture.variants[1]!.id);
  await expect(page.getByTestId("badge-variant-" + variantLink!.id)).toContainText("Negro");

  await openImages(page);
  await page.getByTestId("btn-detach-media-" + links[0]!.id).click();
  await page.getByTestId("btn-confirm-detach-" + links[0]!.id).click();
  await expect(page.getByTestId("media-card-" + links[0]!.id)).toHaveCount(0);
  expect(await sql`select id from media_assets where id = ${fixture.assets[0]!.id}`).toHaveLength(
    1
  );
  expect(await sql`select id from product_media where id = ${variantLink!.id}`).toHaveLength(1);

  const publicResponse = await page.goto("/productos/" + fixture.catalog[0]!.slug);
  expect(publicResponse?.status()).toBe(200);
  await expect(page.getByTestId("product-detail-hero")).toBeVisible();
  const publicImage = page.locator('main img[src*="/library/images/"]').first();
  await expect(publicImage).toHaveJSProperty("complete", true);
  await expect(publicImage).not.toHaveJSProperty("naturalWidth", 0);
  await page.goto("/productos");
  await expect(page.locator("main")).toBeVisible();
  expect(transforms).toEqual([]);
});

test("usa una imagen global en un bloque editorial y guarda la referencia", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(90000);
  await login(page, baseURL!);
  await deliverFixtures(page);
  const product = fixture.catalog[0]!;
  const path = "/admin/products/" + product.id + "/story";
  const response = await page.goto(path, { waitUntil: "networkidle" });
  expect(response?.status()).toBe(200);
  await expect(page.getByTestId("story-save-draft")).toBeVisible({ timeout: 25000 });
  await page
    .getByTestId("story-add-block")
    .or(page.getByRole("button", { name: "Agregar primer bloque" }))
    .first()
    .click();
  await page
    .getByRole("dialog", { name: "Agregar bloque" })
    .getByRole("button", { name: /Imagen a todo lo ancho/i })
    .click();
  await page.locator('[data-testid^="select-media-field-"]').first().click();
  const picker = page.getByRole("dialog", { name: /Seleccionar imagen/ });
  await picker.getByRole("button", { name: "Elegir de la biblioteca" }).click();
  await picker.getByRole("searchbox").fill(assetName(9));
  await picker.getByRole("button", { name: "Buscar", exact: true }).click();
  await picker.getByRole("radio", { name: assetName(9), exact: true }).check();
  await picker.getByRole("button", { name: "Usar imagen", exact: true }).click();
  await expect(picker).toHaveCount(0);
  await page.getByTestId("story-save-draft").click();
  await expect(page.getByTestId("story-success")).toContainText("Borrador");
  await page.reload();
  await expect(page.locator('[data-testid^="editor-full-bleed-image-"] img')).toHaveAttribute(
    "src",
    /accesorio-receptor/
  );
  const linked =
    await sql`select placement from product_media where product_id = ${product.id} and media_asset_id = ${fixture.assets[9]!.id}`;
  expect(linked).toEqual([{ placement: "STORY" }]);
});

test("identifica secciones de inicio visibles y ocultas, y respeta el filtro de imágenes sin uso", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(90000);
  const asset = fixture.assets[10]!;
  const uses = await seedHomeImageUses(sql, asset.id);
  try {
    await login(page, baseURL!);
    const transforms = await deliverFixtures(page);
    await page.goto("/admin/multimedia", { waitUntil: "networkidle" });
    const search = page.getByRole("searchbox", { name: "Nombre de archivo" });
    const apply = page.getByRole("button", { name: "Aplicar filtros" });
    const images = page.getByRole("list", { name: "Imágenes" });
    await search.fill(assetName(10));
    await page.getByLabel("Asignación").selectOption("unassigned");
    await apply.click();
    await expect(page.getByText("No se encontraron imágenes.", { exact: true })).toBeVisible();
    await expect(images.locator(":scope > li")).toHaveCount(0);

    await page.getByLabel("Asignación").selectOption("assigned");
    await apply.click();
    const row = images.locator(":scope > li").filter({ hasText: assetName(10) });
    await expect(row).toContainText("Con usos registrados");
    await row.getByRole("button", { name: "Ver usos", exact: true }).click();
    const visible = row.getByRole("link", { name: uses.comparison.title, exact: true });
    const hidden = row.getByRole("link", { name: uses.hidden.title, exact: true });
    await expect(visible).toHaveCount(1);
    await expect(hidden).toHaveAttribute("href", "/admin/home#home-section-" + uses.hidden.id);
    await expect(row.getByText("Página de inicio · sección oculta")).toBeVisible();
    await expect(row.getByRole("button", { name: /Eliminar|Borrar/ })).toHaveCount(0);

    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
    await hidden.click();
    await expect(page).toHaveURL(new RegExp("#home-section-" + uses.hidden.id + "$"));
    await expect(page.getByTestId("home-section-" + uses.hidden.id)).toContainText(
      uses.hidden.title
    );
    expect(transforms).toEqual([]);
  } finally {
    await uses.cleanup();
  }
});

test("la biblioteca queda oculta y bloqueada para una cuenta sin catálogo", async ({
  page,
  baseURL,
}) => {
  await login(page, baseURL!, ADMIN_E2E_USERS.orders.email);
  await page.goto("/admin/multimedia");
  await expect(page.getByRole("heading", { name: /Acceso no autorizado/i })).toBeVisible();
  await expect(page.getByRole("link", { name: "Multimedia", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Subir imágenes" })).toHaveCount(0);
});
