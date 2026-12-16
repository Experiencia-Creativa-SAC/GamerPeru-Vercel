import { test, expect } from "@playwright/test";
import { createServerClient } from "@supabase/ssr";
import postgres from "postgres";
import {
  assertLocalDatabaseTarget,
  assertLocalSupabaseApiTarget,
} from "../../src/lib/admin/test-target-guard";
import { seedBulkProductFixtures } from "../fixtures/admin-product-bulk";
import { ADMIN_E2E_PASSWORD, ADMIN_E2E_USERS } from "./helpers/admin-fixtures";

const sql = postgres(assertLocalDatabaseTarget(process.env.DATABASE_URL), { max: 1 });
const supabaseUrl = assertLocalSupabaseApiTarget(process.env.NEXT_PUBLIC_SUPABASE_URL);
let data: Awaited<ReturnType<typeof seedBulkProductFixtures>>;

test.beforeAll(async () => {
  data = await seedBulkProductFixtures(sql);
});
test.afterAll(async () => {
  await data?.cleanup();
  await sql.end();
});

test("selección, cancelación y ciclo de archivo y eliminación desde el listado", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(100_000);
  const cookies: { name: string; value: string }[] = [];
  const client = createServerClient(
    supabaseUrl,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => [],
        setAll: (items) => {
          cookies.push(...items);
        },
      },
    }
  );
  const { error } = await client.auth.signInWithPassword({
    email: ADMIN_E2E_USERS.superadmin.email,
    password: ADMIN_E2E_PASSWORD,
  });
  expect(error).toBeNull();
  await page
    .context()
    .addCookies(cookies.map(({ name, value }) => ({ name, value, url: baseURL! })));
  const list = `/admin/products?search=${data.prefix}`;
  const product = (index: number) => data.products[index]!;
  const row = (index: number) => page.getByTestId(`product-row-${product(index).id}`);
  const select = (index: number) => row(index).getByRole("checkbox");
  const actions = page.getByRole("region", { name: "Acciones masivas" });
  const dialog = page.getByRole("dialog");
  const selectAll = page.getByRole("checkbox", {
    name: "Seleccionar todos los productos de esta página",
  });
  await page.goto(list);
  await expect(page.getByTestId("product-table")).toBeVisible();
  await expect(row(2)).toHaveCount(0);
  await expect(page.getByTestId("quick-filter-con-stock")).toContainText("17");
  await expect(page.getByTestId("quick-filter-archivados")).toContainText("1");

  const visibleCheckbox = page.getByTestId("product-table").locator("tbody input").first();
  await visibleCheckbox.focus();
  await visibleCheckbox.press("Space");
  await expect(selectAll).toHaveAttribute("aria-checked", "mixed");
  await expect(page.locator('tr[data-selected="true"]')).toHaveCount(1);
  await expect(actions.getByRole("status")).toHaveText("1 producto seleccionado");
  await selectAll.check();
  await expect(actions.getByRole("status")).toHaveText("20 productos seleccionados");
  await page.getByTestId("btn-next-page").click();
  await expect(actions).toHaveCount(0);
  await expect(selectAll).not.toBeChecked();
  await selectAll.check();
  await page.getByTestId("quick-filter-con-stock").click();
  await expect(actions).toHaveCount(0);
  await expect(row(1)).toHaveCount(0);

  await page.goto(`${list}&pending=stock`);
  const archiveOne = row(3).getByRole("button", {
    name: `Archivar ${product(3).name}`,
    exact: true,
  });
  await archiveOne.click();
  await expect(dialog.getByText(product(3).name, { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(archiveOne).toBeFocused();
  await expect(row(3)).toBeVisible();
  await archiveOne.click();
  await dialog.getByRole("button", { name: "Archivar", exact: true }).click();
  await expect(row(3)).toHaveCount(0);
  await page.getByTestId("quick-filter-archivados").click();
  await row(3)
    .getByRole("button", { name: `Restaurar ${product(3).name}`, exact: true })
    .click();
  await dialog.getByRole("button", { name: "Restaurar", exact: true }).click();
  await expect(row(3)).toHaveCount(0);

  await page.goto(`${list}&pending=stock`);
  await select(1).check();
  await select(4).check();
  await actions.getByRole("button", { name: "Archivar", exact: true }).click();
  await dialog.getByRole("button", { name: "Archivar", exact: true }).click();
  await expect(row(1)).toHaveCount(0);
  await expect(row(4)).toHaveCount(0);
  await page.getByTestId("quick-filter-archivados").click();
  await expect(page.getByTestId("quick-filter-archivados")).toContainText("3");
  await select(1).check();
  await select(4).check();
  await actions.getByRole("button", { name: "Restaurar", exact: true }).click();
  await dialog.getByRole("button", { name: "Restaurar", exact: true }).click();
  await expect(row(1)).toHaveCount(0);
  await expect(row(4)).toHaveCount(0);

  await page.goto(`${list}&pending=stock`);
  await select(3).check();
  await select(5).check();
  await actions.getByRole("button", { name: "Eliminar", exact: true }).click();
  await expect(dialog.getByText(/vinculado a pedidos históricos/)).toBeVisible();
  const remove = dialog.getByRole("button", { name: "Confirmar eliminación" });
  await expect(remove).toBeDisabled();
  await dialog.getByLabel("Escribe ELIMINAR para confirmar.").fill("eliminar");
  await expect(remove).toBeDisabled();
  await dialog.getByLabel("Escribe ELIMINAR para confirmar.").fill("ELIMINAR");
  await expect(remove).toBeEnabled();
  await dialog.getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row(5)).toBeVisible();
  await expect(actions.getByRole("status")).toHaveText("2 productos seleccionados");
  await actions.getByRole("button", { name: "Eliminar", exact: true }).click();
  await dialog.getByLabel("Escribe ELIMINAR para confirmar.").fill("ELIMINAR");
  await remove.click();
  await expect(page.getByRole("region", { name: "Resultado de la operación" })).toContainText(
    "1 de 2 productos procesados"
  );
  await expect(row(3)).toBeVisible();
  await expect(row(5)).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await row(7)
    .getByRole("button", { name: `Eliminar ${product(7).name}`, exact: true })
    .click();
  await expect(dialog.getByLabel("Escribe ELIMINAR para confirmar.")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Confirmar eliminación" }).click();
  await expect(row(7)).toHaveCount(0);
});
