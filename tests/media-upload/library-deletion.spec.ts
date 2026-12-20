import { createServer } from "node:http";
import { expect, test } from "@playwright/test";
import { createServerClient } from "@supabase/ssr";
import postgres from "postgres";
import { ADMIN_E2E_PASSWORD, ADMIN_E2E_USERS } from "../e2e/helpers/admin-fixtures";
import {
  assertLocalDatabaseTarget,
  assertLocalSupabaseApiTarget,
} from "../../src/lib/admin/test-target-guard";
import { seedMediaLibraryFixtures } from "../fixtures/admin-media-library";

const sql = postgres(assertLocalDatabaseTarget(process.env.DATABASE_URL), { max: 2 });
const supabaseUrl = assertLocalSupabaseApiTarget(process.env.NEXT_PUBLIC_SUPABASE_URL);
const bucket = "/gp-test-upload-deadline/";
const stored = new Set<string>();
const rejected = new Set<string>();
let fixture: Awaited<ReturnType<typeof seedMediaLibraryFixtures>>;
const server = createServer((request, response) => {
  const key = new URL(request.url ?? "/", "http://127.0.0.1:9198").pathname;
  if (
    request.method !== "DELETE" ||
    !key.startsWith(bucket + "library/images/" + fixture.prefix) ||
    !request.headers.authorization?.startsWith("AWS4-HMAC-SHA256 ")
  ) {
    response.writeHead(403).end();
    return;
  }
  if (rejected.has(key)) {
    response.writeHead(503).end();
    return;
  }
  stored.delete(key);
  response.writeHead(204).end();
});

test.beforeAll(async () => {
  fixture = await seedMediaLibraryFixtures(sql);
  fixture.assets.forEach((asset) => stored.add(bucket + asset.object_key));
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(9198, "127.0.0.1", resolve);
  });
});

test.afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  try {
    if (!fixture) return;
    await fixture.cleanup();
    const ids = fixture.assets.map((asset) => asset.id);
    await sql`delete from audit_events where target_id in ${sql(ids)}`;
    await sql`delete from media_deletion_requests where asset_id in ${sql(ids)}`;
    await sql`update media_storage_budget set used_bytes=(select coalesce(sum(file_size_bytes),0)
      from media_assets where security_class='PUBLIC_MEDIA') where id=1`;
  } finally {
    await sql.end();
  }
});

test("selección, confirmación, resultado parcial y reintento de eliminación en escritorio y móvil", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(75_000);
  const browserCookies: { name: string; value: string; url: string }[] = [];
  const client = createServerClient(
    supabaseUrl,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => [],
        setAll: (items) => {
          browserCookies.push(...items.map(({ name, value }) => ({ name, value, url: baseURL! })));
        },
      },
    }
  );
  const { error } = await client.auth.signInWithPassword({
    email: ADMIN_E2E_USERS.superadmin.email,
    password: ADMIN_E2E_PASSWORD,
  });
  expect(error).toBeNull();
  await page.context().addCookies(browserCookies);
  await page.route("**/media/library/images/**", (route) =>
    route.fulfill({ path: "public/media/mega-menu/angulo-2.png" })
  );
  await page.goto("/admin/multimedia");
  await page.getByRole("searchbox", { name: "Nombre de archivo" }).fill(fixture.prefix);
  await page.getByRole("button", { name: "Aplicar filtros" }).click();

  const orphan = fixture.assets[2]!;
  const failed = fixture.assets[3]!;
  const used = fixture.assets[25]!;
  const checkbox = (asset: typeof orphan) =>
    page.getByRole("checkbox", {
      name: "Seleccionar " + asset.object_key.split("/").at(-1),
      exact: true,
    });
  const remove = page.getByRole("button", { name: "Eliminar selección", exact: true });
  const dialog = page.getByRole("dialog", { name: "Eliminar imágenes", exact: true });
  const confirm = dialog.getByRole("button", { name: "Eliminar permanentemente" });
  await checkbox(orphan).focus();
  await checkbox(orphan).press("Space");
  await expect(checkbox(orphan)).toBeChecked();
  await remove.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialog).not.toBeVisible();
  expect(stored.has(bucket + orphan.object_key)).toBe(true);

  await page.getByRole("button", { name: "Lista", exact: true }).click();
  await expect(checkbox(orphan)).toBeChecked();
  await checkbox(used).check();
  await remove.click();
  await expect(dialog).toContainText("2 imágenes");
  await confirm.click();
  const warnings = page.getByRole("region", { name: "Imágenes que no se eliminaron" });
  await expect(
    warnings.getByRole("link", { name: "Mouse de prueba 1", exact: true })
  ).toBeVisible();
  await expect(checkbox(orphan)).toHaveCount(0);
  expect(stored.has(bucket + orphan.object_key)).toBe(false);
  expect(stored.has(bucket + used.object_key)).toBe(true);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Cuadrícula", exact: true }).click();
  rejected.add(bucket + failed.object_key);
  await checkbox(failed).check();
  await remove.click();
  await confirm.click();
  await expect(warnings).toContainText("Puedes reintentarla desde Multimedia.");
  await expect(
    page.getByRole("list", { name: "Imágenes", exact: true }).getByText("Eliminación pendiente")
  ).toBeVisible();
  expect(stored.has(bucket + failed.object_key)).toBe(true);
  rejected.clear();
  await remove.click();
  await confirm.click();
  await expect(checkbox(failed)).toHaveCount(0);
  expect(stored.has(bucket + failed.object_key)).toBe(false);
  expect(
    await sql`select id from media_assets where id in ${sql([orphan.id, failed.id, used.id])}`
  ).toEqual([{ id: used.id }]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
