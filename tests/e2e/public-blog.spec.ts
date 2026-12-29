import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";
import { seedMediaLibraryFixtures } from "../fixtures/admin-media-library";

const dbUrl = new URL(process.env.DATABASE_URL ?? "postgres://invalid");
const apiUrl = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://invalid");
const expectedApiPort = { "54322": "54321", "57232": "57231" }[dbUrl.port as "54322" | "57232"];
if (
  dbUrl.hostname !== "127.0.0.1" ||
  dbUrl.pathname !== "/postgres" ||
  !["postgres:", "postgresql:"].includes(dbUrl.protocol) ||
  !expectedApiPort ||
  apiUrl.origin !== "http://127.0.0.1:" + expectedApiPort
) {
  throw new Error("Las pruebas editoriales requieren bases y autenticación locales emparejadas.");
}
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!key) throw new Error("Falta la credencial de servicio del entorno local.");
const sql = postgres(dbUrl.href, { max: 2 });
const auth = createClient(apiUrl.origin, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const articleId = randomUUID();
const draftId = randomUUID();
const hiddenId = randomUUID();
const slug = "guia-de-mouses-fps-qa-" + articleId.slice(0, 8);
const path = "/blog/" + slug;
const category = "/blog/categoria/guias-de-compra";
const title = "Cómo elegir un mouse para juegos FPS";
const inventoryLocation = randomUUID();
const specSchema = randomUUID();
const password = "E2e-public-blog-" + randomUUID();
const articleIds = [articleId, hiddenId];
const coverAlt = "Vista lateral de un mouse gaming negro";
const canary = "qa-privado-usuario@example.test";
let fixture: Awaited<ReturnType<typeof seedMediaLibraryFixtures>> | undefined;
let actor: { email: string; id: string } | undefined;

async function capture(page: Page, name: string, mobile = false) {
  if (!process.env.BLOG_E2E_SCREENSHOTS) return;
  await page.screenshot({
    path: join(
      process.env.BLOG_E2E_SCREENSHOTS,
      "blog-" + name + (mobile ? "-movil" : "-escritorio") + ".png"
    ),
    fullPage: mobile || name === "articulo",
    animations: "disabled",
  });
}

async function operator() {
  const email = "public-blog-" + randomUUID() + "@example.test";
  const { data, error } = await auth.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error || !data.user) throw new Error("No se pudo preparar el operador de prueba local.");
  actor = { id: data.user.id, email };
  await sql`insert into user_roles(auth_user_id,role_id) select ${actor.id},id from roles where name='SUPER_ADMIN'`;
  await sql`insert into customer_profiles(id,auth_user_id,first_name,last_name)
    values (${randomUUID()},${actor.id},'Equipo','Editorial')`;
  return actor;
}

test.afterAll(async () => {
  try {
    await sql.begin(async (tx) => {
      await tx`delete from audit_events where target_type='blog_article' and target_id = any(${tx.array(articleIds)}::text[])`;
      await tx`update blog_articles set status='DRAFT',first_published_at=null,archived_at=null,
        draft_revision_id=null,published_revision_id=null where id = any(${tx.array(articleIds)}::uuid[])`;
      await tx`delete from blog_revision_media where revision_id in
        (select id from blog_article_revisions where article_id = any(${tx.array(articleIds)}::uuid[]))`;
      await tx`delete from blog_revision_products where revision_id in
        (select id from blog_article_revisions where article_id = any(${tx.array(articleIds)}::uuid[]))`;
      await tx`delete from blog_article_revisions where article_id = any(${tx.array(articleIds)}::uuid[])`;
      await tx`delete from blog_articles where id = any(${tx.array(articleIds)}::uuid[])`;
      await tx`delete from inventory_items where location_id=${inventoryLocation}`;
      await tx`delete from inventory_locations where id=${inventoryLocation}`;
      await tx`delete from product_specifications where schema_id=${specSchema}`;
      await tx`delete from category_specification_schemas where id=${specSchema}`;
    });
    if (fixture) await fixture.cleanup();
  } finally {
    if (actor) {
      await sql`delete from customer_profiles where auth_user_id=${actor.id}`;
      await auth.auth.admin.deleteUser(actor.id);
    }
    await sql.end();
  }
});

test("renders published HTML, invalidates ISR and RSC, and isolates search and drafts", async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(130_000);
  if (!baseURL || !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(baseURL))
    throw new Error("Utiliza un servidor HTTP local.");
  const [existing] = await sql`select count(*)::int as count from blog_articles`;
  expect(existing?.count, "El ensayo requiere un blog de prueba vacío").toBe(0);
  const telemetry: string[] = [];
  const imageRequests: string[] = [];
  const photos = await Promise.all(
    [1, 2, 3].map((image) =>
      readFile(join(process.cwd(), "public/media/mega-menu/angulo-" + image + ".webp"))
    )
  );
  const publicContext = await browser.newContext({
    baseURL,
    javaScriptEnabled: false,
    viewport: { width: 1440, height: 1000 },
  });
  const publicPage = await publicContext.newPage();
  const mobile = await browser.newContext({
    baseURL,
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  const mobilePage = await mobile.newPage();
  for (const context of [page.context(), publicContext, mobile]) {
    await context.route(
      /https?:\/\/(?:[^/]+\.)?(?:clarity\.ms|googletagmanager\.com|google-analytics\.com|doubleclick\.net)\//,
      (route) => {
        telemetry.push(route.request().url());
        return route.abort();
      }
    );
    await context.route("**/media/library/images/**", (route) => {
      imageRequests.push(route.request().url());
      const index = /sensor|lateral/.test(route.request().url())
        ? 1
        : /superior|blanco/.test(route.request().url())
          ? 2
          : 0;
      return route.fulfill({ contentType: "image/webp", body: photos[index] });
    });
  }
  await mobile.addInitScript(() => {
    localStorage.setItem("gp-analytics-consent-v1", "granted");
    localStorage.setItem("gp-clarity-consent-v1", "granted");
  });

  await publicPage.goto("/blog");
  await expect(
    publicPage.getByRole("heading", { name: "Todavía no hay artículos", exact: true })
  ).toBeVisible();
  await expect(publicPage.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await capture(publicPage, "vacio");
  await mobilePage.goto("/blog");
  await capture(mobilePage, "vacio", true);
  expect((await publicPage.goto(category))?.status()).toBe(200);
  await expect(
    publicPage.getByRole("heading", { name: "Guías de compra", level: 1 })
  ).toBeVisible();
  await expect(publicPage.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  expect((await publicPage.request.get(path)).status()).toBe(404);
  expect(await (await publicPage.request.get("/sitemap.xml")).text()).not.toContain("/blog/");
  expect((await publicPage.request.get("/blog/categoria/no-existe")).status()).toBe(404);
  const header = await publicPage.request.get("/");
  expect(await header.text()).not.toContain('href="/blog"');

  const staff = await operator();
  fixture = await seedMediaLibraryFixtures(sql);
  const { catalog, variants, assets } = fixture;
  const draftBlocks = [
    { type: "heading", level: 2, text: "Tamaño y agarre" },
    {
      type: "paragraph",
      runs: [
        { text: "Mide tu mano y comprueba el alcance de los botones laterales. ", strong: true },
        { text: "Ver catálogo de periféricos", href: "/productos" },
      ],
    },
    { type: "image", image: { assetId: assets[3]!.id, alt: "Detalle lateral del mouse" } },
    { type: "heading", level: 2, text: "Qué revisar antes de comprar" },
    {
      type: "list",
      ordered: false,
      items: [[{ text: "Tamaño y forma del mouse" }], [{ text: "Ubicación de los botones" }]],
    },
    {
      type: "table",
      table: {
        headings: ["Característica", "Qué revisar", "Cómo comprobarla", "Para quién"],
        rows: [
          ["Agarre", "Forma", "Apoyo de la mano", "FPS"],
          ["Botones", "Distribución", "Alcance del pulgar", "Uso diario"],
        ],
      },
    },
    {
      type: "comparison",
      title: "Comparación de modelos",
      fields: ["peso"],
      models: [
        {
          productId: catalog[0]!.id,
          variantId: variants[0]!.id,
          note: "Revisa el alcance del pulgar.",
        },
        {
          productId: catalog[1]!.id,
          variantId: variants[1]!.id,
          note: "Compara el apoyo de la muñeca.",
        },
      ],
    },
  ];
  await sql.begin(async (tx) => {
    await tx`insert into inventory_locations(id,code,name) values (${inventoryLocation},${inventoryLocation},'Blog QA')`;
    await tx`update product_variants set price_cents=21990, compare_at_price_cents=24990 where id=${variants[0]!.id}`;
    await tx`insert into category_specification_schemas(id,category_id,schema_version,field_definitions)
      values (${specSchema},${catalog[0]!.category_id},1,${tx.json([{ key: "peso", label: "Peso", dataType: "number", unit: "g", filterable: false }])})`;
    await tx`insert into product_specifications(product_id,schema_id,schema_version,spec_values)
      values (${catalog[0]!.id},${specSchema},1,${tx.json({ peso: 62 })}),
      (${catalog[1]!.id},${specSchema},1,${tx.json({ peso: 68 })})`;
    await tx`update product_variants set attributes=${tx.json({ peso: 56 })} where id=${variants[0]!.id}`;
    await tx`insert into inventory_items(id,variant_id,location_id,quantity_on_hand,quantity_reserved)
      values (${randomUUID()},${variants[0]!.id},${inventoryLocation},3,1),
      (${randomUUID()},${variants[1]!.id},${inventoryLocation},1,1)`;
    await tx`insert into blog_articles(id,slug,status,version) values
      (${articleId},${slug},'DRAFT',1),(${hiddenId},${"borrador-" + slug},'DRAFT',1)`;
    await tx`insert into blog_article_revisions(id,article_id,revision_number,title,summary,category,author_name,
      cover_media_id,cover_alt,featured_position,seo_title,seo_description,blocks,created_by)
      values (${draftId},${articleId},1,${title},'Guía de agarre, tamaño y distribución de botones para elegir un mouse.', 'guias-de-compra','Gamer Perú',
      ${assets[25]!.id},${coverAlt},1,'Cómo elegir un mouse para juegos FPS',
      'Compara tamaño, agarre y botones para elegir un mouse para FPS.',${tx.json(draftBlocks)},${staff.id})`;
    const hiddenRevision = randomUUID();
    await tx`insert into blog_article_revisions(id,article_id,revision_number,title,summary,category,author_name,blocks,created_by)
      values (${hiddenRevision},${hiddenId},1,'Borrador privado de mouses FPS','','guias-de-compra','Gamer Perú','[]',${staff.id})`;
    await tx`update blog_articles set draft_revision_id=${hiddenRevision} where id=${hiddenId}`;
    await tx`update blog_articles set draft_revision_id=${draftId} where id=${articleId}`;
    for (const [i, variant] of variants.entries()) {
      await tx`insert into blog_revision_products(revision_id,position,placement,product_id,variant_id)
        values (${draftId},${i},'RELATED',${variant.product_id},${variant.id}),
        (${draftId},${i + 2},'COMPARISON',${variant.product_id},${variant.id})`;
    }
    for (let i = 0; i < 11; i++) {
      const id = randomUUID();
      articleIds.push(id);
      const revision = randomUUID();
      const time = new Date(Date.UTC(2026, 6, i + 1));
      const names = [
        "Agarres palm, claw y fingertip",
        "Cómo ajustar la sensibilidad del mouse",
        "Opciones de conexión inalámbrica",
        "Formas simétricas y ergonómicas",
      ];
      const heading = names[i % names.length] + (i >= names.length ? " · Guía " + (i + 1) : "");
      const asset = assets[i % 9]!;
      await tx`insert into blog_articles(id,slug,status,version) values (${id},${slug + "-" + i},'DRAFT',1)`;
      await tx`insert into blog_article_revisions(id,article_id,revision_number,title,summary,category,author_name,
        cover_media_id,cover_alt,blocks,created_by,published_at)
        values (${revision},${id},1,${heading},'Consejos para comparar mouses según tu equipo y modo de juego.',
        'guias-de-compra','Gamer Perú',${asset.id},'Mouse gaming',${tx.json([{ type: "paragraph", runs: [{ text: "Contenido local de prueba." }] }])},${staff.id},${time})`;
      await tx`update blog_articles set status='PUBLISHED',published_revision_id=${revision},first_published_at=${time} where id=${id}`;
    }
  });

  await page.goto("/auth/login");
  await page.getByLabel("Correo electrónico").fill(staff.email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await page.waitForURL((url) => url.pathname === "/", { waitUntil: "domcontentloaded" });
  await page.getByRole("main").waitFor();
  const editorPath = "/admin/blog/" + articleId;
  await page.goto(editorPath);
  const previewPath = editorPath + "/preview";
  expect(
    (await publicPage.request.get(previewPath, { maxRedirects: 0 })).status()
  ).toBeGreaterThanOrEqual(300);
  const preview = await page.request.get(previewPath);
  expect(await preview.text()).toMatch(/Tamaño y agarre/);
  expect(preview.headers()["cache-control"]).toMatch(/no-store|private/);
  expect((await publicPage.request.get(path)).status()).toBe(404);
  await page.getByRole("button", { name: "Publicar revisión" }).click();
  await page.getByRole("button", { name: "Confirmar publicación" }).click();
  await expect(page.getByRole("status")).toContainText("Revisión publicada.");

  await publicPage.goto("/blog");
  await expect(publicPage.getByRole("heading", { name: title })).toBeVisible();
  await expect(publicPage.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    /^(?!.*noindex).*index/
  );
  await capture(publicPage, "portada");
  await mobilePage.goto("/blog");
  await capture(mobilePage, "portada", true);
  const next = publicPage.getByRole("link", { name: "Siguiente" });
  await expect(next).toHaveAttribute("href", "/blog/pagina/2");
  await next.click();
  await expect(publicPage.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    "https://gamerperu.com/blog/pagina/2"
  );
  await publicPage.goto(category);
  await expect(publicPage.getByRole("heading", { name: title })).toBeVisible();
  await capture(publicPage, "categoria");
  await mobilePage.goto(category);
  await capture(mobilePage, "categoria", true);
  await publicPage.getByRole("link", { name: "Siguiente" }).click();
  await expect(publicPage).toHaveURL(category + "/pagina/2");
  await publicPage.goto(path);
  await expect(publicPage.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  await expect(publicPage.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    "https://gamerperu.com" + path
  );
  await expect(publicPage.locator('meta[property="og:type"]')).toHaveAttribute(
    "content",
    "article"
  );
  expect(
    await publicPage.locator('script[type="application/ld+json"]').last().textContent()
  ).toContain("BlogPosting");
  expect(
    await publicPage.locator('script[type="application/ld+json"]').last().textContent()
  ).toContain("BreadcrumbList");
  await expect(publicPage.getByRole("img", { name: coverAlt })).toBeVisible();
  await expect(publicPage.getByRole("region", { name: "Comparación de modelos" })).toContainText(
    "Mouse de prueba 1"
  );
  const weight = publicPage.getByRole("row", { name: /Peso/ });
  await expect(weight).toContainText("56 g");
  await expect(weight).toContainText("68 g");
  const visibleProducts = publicPage.getByRole("link", { name: /Mouse de prueba 1.*219\.90/ });
  await expect(visibleProducts).toHaveAttribute(
    "href",
    "/productos/" + catalog[0]!.slug + "?color=negro"
  );
  await expect(publicPage.getByRole("link", { name: /Mouse de prueba 2.*Agotado/ })).toBeVisible();
  await expect(publicPage.getByRole("heading", { name: "Artículos relacionados" })).toBeVisible();
  await capture(publicPage, "articulo");
  await mobilePage.goto(path);
  const compare = mobilePage.getByRole("region", { name: "Comparación de modelos" });
  const table = compare.getByRole("table");
  await expect(table).toBeVisible();
  await expect(compare).toHaveAttribute("tabindex", "0");
  expect(await compare.evaluate((region) => region.scrollWidth > region.clientWidth)).toBe(true);
  await compare.focus();
  await expect(compare).toBeFocused();
  await mobilePage.keyboard.press("ArrowRight");
  expect(await mobilePage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    390
  );
  await mobilePage
    .getByRole("navigation", { name: "Índice de contenidos" })
    .getByRole("link", { name: "Qué revisar antes de comprar" })
    .click();
  await expect(mobilePage).toHaveURL(/#seccion-4$/);
  await mobilePage.evaluate(() => window.scrollTo(0, 0));
  await capture(mobilePage, "articulo", true);
  expect(imageRequests.length).toBeGreaterThan(0);
  expect(
    imageRequests.every((url) => !/\/_next\/image|\/fotos\/|cdn-cgi\/image|imagedelivery/.test(url))
  ).toBe(true);

  await publicPage.goto("/blog");
  await expect(publicPage.getByRole("searchbox", { name: "Buscar artículos" })).toBeVisible();
  await publicPage.getByRole("searchbox", { name: "Buscar artículos" }).fill("mouse");
  await publicPage.getByRole("button", { name: "Buscar artículos" }).click();
  await expect(publicPage).toHaveURL(/\/blog\/buscar\?q=mouse$/);
  await expect(publicPage.getByRole("heading", { name: title })).toBeVisible();
  await expect(publicPage.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(publicPage.locator('meta[name="referrer"]')).toHaveAttribute(
    "content",
    "no-referrer"
  );
  await capture(publicPage, "buscar");
  await mobilePage.goto("/blog/buscar?q=mouse");
  await capture(mobilePage, "buscar", true);
  await mobilePage.goto("/blog/buscar?q=" + encodeURIComponent(canary));
  await expect(mobilePage.getByRole("heading", { name: "No encontramos artículos" })).toBeVisible();
  await mobilePage.getByRole("link", { name: "Ver el blog", exact: true }).click();
  expect(await mobilePage.evaluate(() => document.referrer)).not.toContain(canary);
  expect(telemetry).toEqual([]);
  const search = await publicPage.request.get("/blog/buscar?q=mouse");
  expect(search.headers()["cache-control"]).toMatch(/no-store|private/);
  expect((await publicPage.request.get("/blog/buscar?q=mouse&page=999")).status()).toBe(404);
  const publishedSitemap = await (await publicPage.request.get("/sitemap.xml")).text();
  expect(publishedSitemap).toContain(path);
  expect(publishedSitemap).not.toContain("borrador-" + slug);
  expect(publishedSitemap).not.toContain("/blog/buscar");

  await page.getByLabel("Título", { exact: true }).fill("Título privado de la segunda revisión");
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await expect(page.getByRole("status")).toContainText("Borrador guardado.");
  const rsc = await publicPage.request.get(path, { headers: { RSC: "1" } });
  expect(rsc.headers()["content-type"]).toContain("text/x-component");
  expect(await rsc.text()).toContain(title);
  expect(await (await publicPage.request.get(path)).text()).not.toContain(
    "Título privado de la segunda revisión"
  );
  await page.getByRole("button", { name: "Archivar", exact: true }).click();
  await page.getByRole("button", { name: "Confirmar archivado" }).click();
  await expect(page.getByRole("status")).toContainText("Artículo archivado.");
  const archived = await publicPage.request.get(path);
  expect(archived.status()).toBe(404);
  expect(await archived.text()).not.toContain(title);
  expect(
    await (await publicPage.request.get(path, { headers: { RSC: "1" } })).text()
  ).not.toContain(title);
  for (const url of [
    "/blog",
    category,
    "/blog/buscar?q=mouse",
    "/sitemap.xml",
    "/blog/" + slug + "-1",
  ])
    expect(await (await publicPage.request.get(url)).text(), url).not.toContain(
      'href="' + path + '"'
    );
  expect(await (await publicPage.request.get("/sitemap.xml")).text()).not.toContain(
    path + "</loc>"
  );

  for (const url of [
    "/productos",
    "/carrito",
    "/checkout",
    "/manifest.webmanifest",
    "/feeds/google-merchant.xml",
  ]) {
    const response = await publicPage.request.get(url);
    expect(response.ok(), url).toBe(true);
  }
  const feed = await (await publicPage.request.get("/feeds/google-merchant.xml")).text();
  expect(feed).toContain("219.90 PEN");
  expect(feed).toContain("in_stock");
  expect(feed).toContain("out_of_stock");
  expect(feed).not.toContain("blog/");
  await mobile.close();
  await publicContext.close();
});
