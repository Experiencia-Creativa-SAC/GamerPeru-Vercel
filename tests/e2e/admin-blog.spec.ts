import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";
import { seedMediaLibraryFixtures } from "../fixtures/admin-media-library";

const dbUrl = new URL(process.env.DATABASE_URL ?? "postgres://invalid");
const apiUrl = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://invalid");
const pairedPort = new Map([
  ["54322", "54321"],
  ["57232", "57231"],
]).get(dbUrl.port);
if (
  dbUrl.hostname !== "127.0.0.1" ||
  dbUrl.pathname !== "/postgres" ||
  !pairedPort ||
  apiUrl.origin !== "http://127.0.0.1:" + pairedPort ||
  !["postgres:", "postgresql:"].includes(dbUrl.protocol)
) {
  throw new Error("El ensayo del editor requiere PostgreSQL y Supabase locales emparejados.");
}
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!key) throw new Error("Falta la clave de servicio de la instancia Supabase local.");
const auth = createClient(apiUrl.origin, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const sql = postgres(dbUrl.href, { max: 2 });
const password = "E2e-blog-" + randomUUID();
const users: { id: string; email: string }[] = [];
let fixture: Awaited<ReturnType<typeof seedMediaLibraryFixtures>>;
let articleId: string | undefined;
let capture: string | undefined;

async function makeStaff(role: "SUPER_ADMIN" | "ADMIN_CATALOG") {
  const email = "blog-qa-" + randomUUID() + "@example.test";
  const { data, error } = await auth.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error || !data.user) throw new Error("No se pudo crear la cuenta de prueba local.");
  const actor = { id: data.user.id, email };
  users.push(actor);
  await sql`insert into public.user_roles(auth_user_id, role_id)
    select ${actor.id}, id from public.roles where name=${role}`;
  await sql`insert into public.customer_profiles(id,auth_user_id,first_name,last_name)
    values (${randomUUID()},${actor.id},'Equipo','Editorial')`;
  return actor;
}

async function login(page: Page, email: string, path = "/admin/blog") {
  const base = new URL(page.context().pages()[0]?.url() ?? "about:blank");
  if (base.protocol !== "about:" && base.hostname !== "127.0.0.1" && base.hostname !== "localhost")
    throw new Error("El ensayo del panel solo puede ejecutarse en localhost.");
  await page.goto("/auth/login");
  expect(new URL(page.url()).hostname).toMatch(/^(127\.0\.0\.1|localhost)$/);
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await page.waitForURL((url) => url.pathname === "/", { waitUntil: "domcontentloaded" });
  await page.getByRole("main").waitFor();
  await page.goto(path, { waitUntil: "domcontentloaded" });
}

test.beforeAll(async () => {
  fixture = await seedMediaLibraryFixtures(sql);
  capture = process.env.BLOG_E2E_SCREENSHOTS;
});

test.afterAll(async () => {
  try {
    if (articleId) {
      await sql.begin(async (tx) => {
        await tx`delete from audit_events where target_type='blog_article' and target_id=${articleId!}`;
        await tx`update blog_articles set status='DRAFT', first_published_at=null, archived_at=null,
          draft_revision_id=null, published_revision_id=null where id=${articleId!}`;
        await tx`delete from blog_revision_media where revision_id in
          (select id from blog_article_revisions where article_id=${articleId!})`;
        await tx`delete from blog_revision_products where revision_id in
          (select id from blog_article_revisions where article_id=${articleId!})`;
        await tx`delete from blog_article_revisions where article_id=${articleId!}`;
        await tx`delete from blog_articles where id=${articleId!}`;
      });
    }
    if (fixture) await fixture.cleanup();
  } finally {
    for (const { id } of users) {
      await sql`delete from public.customer_profiles where auth_user_id=${id}`;
      await auth.auth.admin.deleteUser(id);
    }
    await sql.end();
  }
});

test("editor privado, Multimedia, revisión publicada, responsive y archivado", async ({
  page,
  browser,
}) => {
  test.setTimeout(125_000);
  const baseURL = test.info().project.use.baseURL;
  if (!baseURL || !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(baseURL))
    throw new Error("El ensayo exige una URL HTTP local");
  const editor = await makeStaff("ADMIN_CATALOG");
  const publisher = await makeStaff("SUPER_ADMIN");
  const image = await readFile(join(process.cwd(), "public/media/mega-menu/angulo-1.webp"));
  await page.route("https://gravatar.com/**", (route) => route.abort());
  await page.route("**/media/library/images/**", (route) =>
    route.fulfill({ contentType: "image/webp", body: image })
  );
  await page.goto("/admin/blog");
  await expect(page).toHaveURL(/\/auth\/login/);
  const publicBlog = await page.request.get("/blog");
  expect(publicBlog.status()).toBe(200);
  expect(await publicBlog.text()).toContain("noindex");
  const sitemap = await page.request.get("/sitemap.xml");
  expect(sitemap.ok()).toBe(true);
  expect(await sitemap.text()).not.toContain("/blog");

  await login(page, editor.email);
  await expect(page.getByRole("heading", { name: "Blog", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Todavía no hay artículos" })).toBeVisible();
  await page.getByRole("link", { name: "Nuevo artículo" }).click();
  await page.getByLabel("Título", { exact: true }).fill("Cómo elegir un mouse para juegos FPS");
  await expect(page.getByLabel("Slug")).toHaveValue("como-elegir-un-mouse-para-juegos-fps");
  await page
    .getByLabel("Resumen")
    .fill("Borrador de prueba para revisar el tamaño, el agarre y los controles de un mouse.");
  await page.getByLabel("Autor", { exact: true }).fill("Equipo editorial");
  await page.getByRole("button", { name: "Agregar bloque" }).click();
  await page
    .getByLabel("Texto del párrafo")
    .fill("Empieza por comprobar el tamaño de tu mano y la forma en que sujetas el mouse.");
  await page.getByLabel("Tipo de bloque").selectOption("heading");
  await page.getByRole("button", { name: "Agregar bloque" }).click();
  await page.getByLabel("Texto del encabezado").fill("Tamaño y tipo de agarre");
  await page.getByRole("button", { name: "Subir bloque 2" }).click();

  await page.getByRole("button", { name: "Elegir de Multimedia" }).click();
  const picker = page.getByRole("dialog", { name: "Elegir imagen" });
  await picker.getByRole("radio").first().check();
  await picker.getByRole("button", { name: "Usar imagen" }).click();
  await page.getByLabel("Texto alternativo").fill("Mouse de ejemplo en un escritorio");
  await page.getByRole("button", { name: "Añadir producto" }).click();
  const selector = page.getByRole("dialog", { name: "Elegir producto" });
  await selector.getByLabel("Buscar por nombre o SKU").fill(fixture.variants[0]!.sku);
  await selector.getByRole("radio", { name: fixture.catalog[0]!.name }).check();
  await selector.getByLabel("Variante").selectOption({ label: "Negro" });
  await selector.getByRole("button", { name: "Añadir producto" }).click();
  await page.getByText("Metadatos SEO", { exact: true }).click();
  await page.getByLabel("Título SEO").fill("Guía de mouse para FPS");
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await expect(page).toHaveURL(/\/admin\/blog\/[a-f0-9-]{36}$/);
  articleId = new URL(page.url()).pathname.split("/").at(-1);
  if (!articleId) throw new Error("No se asignó la identidad del borrador.");
  await expect(page.getByRole("button", { name: "Publicar revisión" })).toHaveCount(0);
  const path = "/admin/blog/" + articleId;
  const preview = await page.request.get(path + "/preview");
  expect(preview.status()).toBe(200);
  const previewCache = preview.headers()["cache-control"] ?? "";
  expect(previewCache).not.toMatch(/\bpublic\b|s-maxage=[1-9]/);
  if (process.env.BLOG_E2E_PRODUCTION === "1") expect(previewCache).toContain("no-store");
  else expect(previewCache).toMatch(/no-store|no-cache/);
  const previewHtml = await preview.text();
  expect(previewHtml).toContain("noindex");
  expect(previewHtml).toMatch(/<h2[^>]*>Tamaño y tipo de agarre<\/h2>/);
  const outsider = await browser.newContext({ baseURL });
  try {
    const privateResponse = await outsider.request.get(path + "/preview", { maxRedirects: 0 });
    expect([302, 303, 307, 308, 404]).toContain(privateResponse.status());
    expect(await privateResponse.text()).not.toContain("Cómo elegir un mouse");
  } finally {
    await outsider.close();
  }

  await page.context().clearCookies();
  await login(page, publisher.email, path);
  await expect(page.getByRole("button", { name: "Publicar revisión" })).toBeEnabled();
  if (capture) {
    await page.setViewportSize({ width: 1440, height: 1010 });
    await expect
      .poll(() =>
        page.getByRole("heading", { name: "Editar artículo" }).evaluate((heading) => {
          for (let element: Element | null = heading; element; element = element.parentElement) {
            if (Number(getComputedStyle(element).opacity) < 1) return false;
          }
          return true;
        })
      )
      .toBe(true);
    await page.screenshot({
      path: join(capture, "blog-editor-escritorio.png"),
      animations: "disabled",
    });
    await page.setViewportSize({ width: 390, height: 844 });
    const dimensions = await page.evaluate(() => [
      document.documentElement.scrollWidth,
      window.innerWidth,
    ]);
    expect(dimensions[0]).toBeLessThanOrEqual(dimensions[1]!);
    await page.screenshot({
      path: join(capture, "blog-editor-movil.png"),
      animations: "disabled",
      fullPage: true,
    });
    await page.setViewportSize({ width: 1440, height: 1010 });
  }
  await page.getByRole("button", { name: "Publicar revisión" }).click();
  await page.getByRole("button", { name: "Confirmar publicación" }).click();
  await expect(page.getByRole("status")).toContainText("Revisión publicada.");
  await page.getByLabel("Título", { exact: true }).fill("Revisión posterior para FPS");
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await expect(page.getByRole("status")).toContainText("Borrador guardado.");

  const [versions] = await sql`select p.title as published, d.title as draft
    from blog_articles a join blog_article_revisions p on p.id=a.published_revision_id
    join blog_article_revisions d on d.id=a.draft_revision_id where a.id=${articleId}`;
  expect(versions).toMatchObject({
    published: "Cómo elegir un mouse para juegos FPS",
    draft: "Revisión posterior para FPS",
  });
  await page.getByRole("button", { name: "Archivar", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Archivar artículo" })
    .getByRole("button", { name: "Cancelar" })
    .click();
  await expect(page.getByRole("dialog", { name: "Archivar artículo" })).toHaveCount(0);
  await page.getByRole("button", { name: "Archivar", exact: true }).click();
  await page.getByRole("button", { name: "Confirmar archivado" }).click();
  await expect(page.getByRole("status")).toContainText("Artículo archivado.");
  await page.goto("/admin/blog");
  await page.getByLabel("Categoría").selectOption("guias-de-compra");
  await page.getByLabel("Estado").selectOption("ARCHIVED");
  await page.getByRole("button", { name: "Filtrar", exact: true }).click();
  await expect(page.getByRole("link", { name: /Revisión posterior para FPS/ })).toBeVisible();
});
