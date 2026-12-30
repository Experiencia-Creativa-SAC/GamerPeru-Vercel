import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync, inflateSync } from "node:zlib";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import postgres from "postgres";
import { assertLocalDatabaseTarget } from "../../src/lib/admin/test-target-guard";
import {
  cookieDialog,
  preferenceLabels,
  savePreferences,
} from "../analytics-e2e/cookie-preferences";
import {
  loopbackPort,
  startLoopbackOrigin,
  storefrontOrigin as origin,
} from "../analytics-e2e/loopback-origin";

const assets = process.env.CLARITY_TEST_ASSETS;
if (!assets) throw new Error("CLARITY_TEST_ASSETS must contain tag.js, runtime.js and gtag.js.");
const clarityLoader = "https://www.clarity.ms/tag/zzjvfkqnx4";
const gaLoader = "https://www.googletagmanager.com/gtag/js?id=G-QE4QC03W0Z";
const tag = readFileSync(join(assets, "tag.js"), "utf8");
const sdkUrl = tag.match(/https:\/\/scripts\.clarity\.ms\/[^"'\s]+\/clarity\.js/)?.[0];
if (!sdkUrl) throw new Error("The Clarity runtime URL is missing from the downloaded loader.");
const sdk = readFileSync(join(assets, "runtime.js"));
const ga = readFileSync(join(assets, "gtag.js"));
const before = "clarity-consented-marker";
const after = "clarity-revoked-marker";
const privateMarker = "privadoclarityficticio";
const privateText = "cliente-privado-clarity-ficticio";
const db = postgres(assertLocalDatabaseTarget(process.env.DATABASE_URL), { max: 1 });
const productId = randomUUID();
const productName = "Mouse de prueba Clarity";
const slug = "replay-clarity-" + productId.slice(0, 6);
const publicImage = "catalog/clarity/" + slug + ".webp";
const variantId = randomUUID();
const photoId = randomUUID();
const stockId = randomUUID();
type StoreWindow = Window & {
  clarity?: ((...args: unknown[]) => void) & { v?: string };
  next?: { router: { push(href: string): void } };
};

test.use({
  serviceWorkers: "block",
  ignoreHTTPSErrors: true,
  launchOptions: {
    args: [
      "--no-proxy-server",
      "--host-resolver-rules=MAP gamerperu.com 127.0.0.1:" +
        loopbackPort +
        ", EXCLUDE localhost, MAP * ~NOTFOUND",
    ],
  },
});

let stopServer: () => Promise<void>;
test.beforeAll(async () => {
  stopServer = await startLoopbackOrigin();
  await db.begin(async (sql) => {
    await sql`
      insert into media_assets (id, object_key, mime_type, file_size_bytes, alt_text)
      values (${photoId}, ${publicImage}, 'image/webp', 40, 'Imagen pública de la ficha de prueba')
    `;
    const product = await sql`
      insert into products (id, brand_id, category_id, name, slug, status, primary_media_id)
      select ${productId}, brand_id, category_id, ${productName}, ${slug}, 'PUBLISHED', ${photoId}
      from products where slug = 'mouse-cart-e2e'
    `;
    if (product.count !== 1) throw new Error("Falta la ficha de catálogo aislada mouse-cart-e2e.");
    await sql`
      insert into product_variants (id, product_id, sku, title, price_cents, weight_grams)
      values (${variantId}, ${productId}, ${slug}, 'Negro', 12990, 49)
    `;
    const stock = await sql`
      insert into inventory_items (id, variant_id, location_id, quantity_on_hand)
      select ${stockId}, ${variantId}, inventory_items.location_id, 5
      from inventory_items join product_variants v on v.id = inventory_items.variant_id
      where v.sku = 'GP-CART-E2E-BLK' limit 1
    `;
    if (stock.count !== 1) throw new Error("Falta el inventario de la ficha aislada.");
  });
});
test.afterAll(async () => {
  try {
    await db.begin(async (sql) => {
      await sql`delete from inventory_items where id = ${stockId}`;
      await sql`delete from products where id = ${productId}`;
      await sql`delete from media_assets where id = ${photoId}`;
    });
  } finally {
    await db.end();
    await stopServer?.();
  }
});

async function capture(context: BrowserContext, held?: "loader" | "runtime") {
  const calls: {
    path: string;
    wire: string;
    envelope: unknown[];
    replay: boolean;
    replayData: string;
  }[] = [];
  const google: string[] = [];
  const gaScripts: string[] = [];
  let resume = () => {};
  const wait = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await context.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname.endsWith("/" + publicImage)) {
      return route.fulfill({
        contentType: "image/webp",
        body: Buffer.from("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA", "base64"),
      });
    }
    if (url.origin === origin) return route.continue();
    if (url.href === gaLoader) {
      gaScripts.push(url.pathname);
      return route.fulfill({ contentType: "application/javascript", body: ga });
    }
    if (url.hostname.endsWith(".google-analytics.com") && url.pathname === "/g/collect") {
      for (const row of (req.postData() ?? "").split("\n")) {
        const fields = new URLSearchParams(row);
        google.push(fields.get("en") ?? url.searchParams.get("en") ?? "");
      }
      return route.fulfill({ status: 204 });
    }
    if (!/(^|\.)(clarity\.ms|bing\.com|microsoft\.com|msn\.com|live\.com)$/.test(url.hostname))
      return route.abort();
    const headers = await req.allHeaders();
    const bytes = req.postDataBuffer() ?? Buffer.alloc(0);
    const body = (
      bytes[0] === 31 && bytes[1] === 139
        ? gunzipSync(bytes)
        : headers["content-encoding"] === "deflate"
          ? inflateSync(bytes)
          : bytes
    ).toString();
    const payload = url.pathname === "/collect" && body ? JSON.parse(body) : {};
    const raw = [req.url(), JSON.stringify(headers), body].join("\n");
    let wire = raw;
    try {
      wire = raw + "\n" + decodeURIComponent(raw.replace(/%(?![\da-f]{2})/gi, "%25"));
    } catch {
      // Preserve raw headers and body when percent encoding is malformed.
    }
    calls.push({
      path: url.pathname,
      wire,
      envelope: payload.e ?? [],
      replay: !!payload.p?.length,
      replayData: JSON.stringify(payload.p ?? []),
    });
    if (url.href === clarityLoader || url.href === sdkUrl) {
      if (held === (url.href === clarityLoader ? "loader" : "runtime")) await wait;
      await route
        .fulfill({
          contentType: "application/javascript",
          body: url.href === clarityLoader ? tag : sdk,
        })
        .catch((error: unknown) => {
          // A document transition can cancel a deliberately delayed resource.
          if (
            !(error instanceof Error) ||
            !/closed|Invalid InterceptionId|aborted|not found/i.test(error.message)
          )
            throw error;
        });
      return;
    }
    return route.fulfill({ status: 204 });
  });
  return {
    calls,
    google,
    gaScripts,
    resume,
    uploads: () => calls.filter(({ path }) => path === "/collect"),
    assertSafe: async () => {
      expect(
        calls
          .filter(({ wire }) =>
            [privateMarker, privateText].some((marker) => wire.toLowerCase().includes(marker))
          )
          .map(({ path }) => path)
      ).toEqual([]);
      expect(calls.filter(({ path }) => path.endsWith("/c.gif"))).toEqual([]);
      expect((await context.cookies()).filter(({ name }) => ["MUID", "SM"].includes(name))).toEqual(
        []
      );
    },
  };
}

async function openHome(page: Page, recorded = true) {
  if (recorded)
    await page.addInitScript(() => {
      for (const [key, value] of [
        ["gp-clarity-consent-v1", "granted"],
        ["gp-analytics-consent-v1", "denied"],
      ] as const) {
        if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
      }
    });
  await page.goto(origin + "/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (window as StoreWindow).next?.router);
  await page.evaluate(() => {
    document.documentElement.dataset.testDocument = "original";
  });
}

async function push(page: Page, path: string, newDocument = false, landingPath = path) {
  await page.waitForFunction(() => (window as StoreWindow).next?.router);
  await page.evaluate((href) => (window as StoreWindow).next!.router.push(href), path);
  await expect(page).toHaveURL(origin + landingPath);
  await expect
    .poll(() => page.locator("html").getAttribute("data-test-document"), { message: path })
    .toBe(newDocument ? null : "original");
}

async function waitForSdk(page: Page) {
  await page.waitForFunction(() => !!(window as StoreWindow).clarity?.v);
}

async function customEvent(page: Page, name: string) {
  await page.evaluate((value) => (window as StoreWindow).clarity?.("event", value), name);
}

test("independent consent, advertising denied, revocation and GA4 coexistence", async ({
  context,
  page,
}) => {
  const wire = await capture(context);
  await openHome(page, false);
  const personalize = page.getByRole("button", { name: "Configurar cookies", exact: true });
  await expect(personalize).toBeVisible();
  expect(wire.calls).toEqual([]);
  expect(wire.gaScripts).toEqual([]);
  expect(wire.google).toEqual([]);
  await personalize.click();
  const necessary = page.getByRole("checkbox", { name: preferenceLabels.necessary });
  await expect(necessary).toBeDisabled();
  await expect(necessary).toBeChecked();
  await expect(page.getByRole("checkbox", { name: preferenceLabels.recording })).not.toBeChecked();
  await savePreferences(page, { analytics: true });
  await expect.poll(() => wire.google).toContain("page_view");
  expect(wire.calls).toEqual([]);
  await expect(cookieDialog(page)).toBeHidden();
  expect(wire.calls).toEqual([]);
  await page.getByRole("button", { name: "Preferencias de cookies" }).click();
  await savePreferences(page, { recording: true });
  await waitForSdk(page);
  await expect.poll(() => wire.uploads().some(({ replay }) => replay)).toBe(true);
  expect((await context.cookies()).map(({ name }) => name)).toContain("_clck");
  await customEvent(page, before);
  await page.getByRole("button", { name: "Preferencias de cookies" }).click();
  await savePreferences(page, { recording: false });
  await customEvent(page, after);
  await push(page, "/carrito");
  await expect
    .poll(() => wire.google.filter((event) => event === "page_view").length, { timeout: 15000 })
    .toBe(2);
  await expect.poll(() => wire.uploads().some(({ wire }) => wire.includes(before))).toBe(true);
  const stopped = wire.uploads().length;
  await page.waitForTimeout(1800);
  expect(wire.uploads()).toHaveLength(stopped);
  expect(wire.calls.every(({ wire }) => !wire.includes(after))).toBe(true);
  expect((await context.cookies()).map(({ name }) => name)).not.toContain("_clck");
  await wire.assertSafe();
});

for (const width of [1440, 360]) {
  test(`bottom cookie banner, rejection and joint acceptance at ${width}px`, async ({
    context,
    page,
  }, info) => {
    await page.setViewportSize({ width, height: width === 360 ? 640 : 900 });
    if (width === 360) {
      await page.addInitScript(() => {
        const original = window.matchMedia.bind(window);
        window.matchMedia = (query) => {
          const result = original(query);
          if (query === "(display-mode: standalone)")
            Object.defineProperty(result, "matches", { value: true });
          return result;
        };
      });
    }
    const wire = await capture(context);
    await openHome(page, false);
    const notice = cookieDialog(page);
    const accept = notice.getByRole("button", { name: "Aceptar cookies" });
    const configure = notice.getByRole("button", { name: "Configurar cookies" });
    const reject = notice.getByRole("button", { name: "Rechazar opcionales" });
    await expect(notice.getByRole("button")).toHaveText(["Configurar cookies", "Aceptar cookies"]);
    await expect(notice).toHaveAccessibleName("Tu privacidad es importante");
    await expect(notice).toHaveAccessibleDescription(
      "Utilizamos cookies necesarias y herramientas de análisis, incluidas grabaciones de navegación, para mejorar tu experiencia en GamerPerú."
    );
    await expect(notice.getByRole("heading")).toBeFocused();
    expect(await notice.evaluate((element) => element.matches(":modal"))).toBe(true);
    await expect(notice).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(configure).toHaveCSS("border-top-color", "rgb(225, 29, 72)");
    await expect(accept).toHaveCSS("background-color", "rgb(225, 29, 72)");
    const bounds = await notice.boundingBox();
    const acceptBounds = await accept.boundingBox();
    const configureBounds = await configure.boundingBox();
    const textBounds = await notice.getByRole("heading").boundingBox();
    expect(bounds?.x).toBe(0);
    expect(bounds?.width).toBe(width);
    expect(bounds!.y + bounds!.height).toBeCloseTo(width === 360 ? 640 : 900, 0);
    expect(await notice.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
      true
    );
    expect(
      await notice.evaluate((element) => getComputedStyle(element, "::backdrop").backgroundColor)
    ).toBe("rgba(9, 9, 11, 0.28)");
    expect(configureBounds!.x + configureBounds!.width).toBeLessThan(acceptBounds!.x);
    expect(acceptBounds!.height).toBeGreaterThanOrEqual(44);
    expect(acceptBounds!.height).toBe(configureBounds!.height);
    if (width === 360) {
      expect(textBounds!.y + textBounds!.height).toBeLessThan(configureBounds!.y);
      expect(await page.evaluate(() => matchMedia("(display-mode: standalone)").matches)).toBe(
        true
      );
    } else {
      expect(textBounds!.x + textBounds!.width).toBeLessThan(configureBounds!.x);
    }
    expect(wire.calls).toHaveLength(0);
    expect(wire.gaScripts).toHaveLength(0);
    await page.screenshot({ path: info.outputPath("aviso.png"), animations: "disabled" });
    await configure.press("Enter");
    await expect(notice.getByRole("heading")).toBeFocused();
    await page.screenshot({ path: info.outputPath("preferencias.png"), animations: "disabled" });
    await notice.getByRole("button", { name: "Cancelar" }).click();
    await expect(configure).toBeFocused();
    await expect(reject).toHaveCount(0);
    await configure.click();
    await reject.click();
    await expect(notice).toBeHidden();
    await page.reload();
    await expect(notice).toBeHidden();
    expect(wire.calls).toHaveLength(0);
    expect(wire.gaScripts).toHaveLength(0);
    await page.evaluate(() => {
      localStorage.removeItem("gp-analytics-consent-v1");
      localStorage.removeItem("gp-clarity-consent-v1");
    });
    await page.reload();
    await accept.click();
    await expect(notice).toBeHidden();
    await waitForSdk(page);
    await expect.poll(() => wire.uploads().some(({ replay }) => replay)).toBe(true);
    await expect.poll(() => wire.google).toEqual(["page_view"]);
    expect(wire.gaScripts).toHaveLength(1);
    const preferences = page.getByRole("button", { name: "Preferencias de cookies" });
    await preferences.click();
    await expect(notice.getByRole("checkbox", { name: preferenceLabels.analytics })).toBeChecked();
    await expect(notice.getByRole("checkbox", { name: preferenceLabels.recording })).toBeChecked();
    await savePreferences(page, { analytics: false, recording: false });
    await expect(preferences).toBeFocused();
    await expect(notice).toBeHidden();
    await expect(page.locator("#gp-clarity")).toHaveCount(0);
    expect((await context.cookies()).map(({ name }) => name)).not.toContain("_clck");
    await wire.assertSafe();
  });
}

for (const dismissal of ["button", "Escape"] as const) {
  test(`dismissal by ${dismissal} after cancelling personalization keeps consent unchanged`, async ({
    context,
    page,
  }) => {
    const wire = await capture(context);
    await openHome(page, false);
    const notice = cookieDialog(page);
    await expect(notice).toBeVisible();
    const personalize = notice.getByRole("button", { name: "Configurar cookies" });
    const analytics = notice.getByRole("checkbox", { name: preferenceLabels.analytics });
    const recording = notice.getByRole("checkbox", { name: preferenceLabels.recording });
    const dismiss = () =>
      dismissal === "button"
        ? notice.getByRole("button", { name: "Cerrar aviso de cookies" }).click()
        : page.keyboard.press("Escape");

    await personalize.click();
    await analytics.check();
    await recording.check();
    await notice.getByRole("button", { name: "Cancelar" }).click();
    await expect(personalize).toBeFocused();
    await expect(notice).toHaveAccessibleName("Tu privacidad es importante");
    if (dismissal === "Escape") {
      // Match the edge failure: Escape reaches the focused dialog without a native cancel event.
      await notice.evaluate((element) => element.setAttribute("closedby", "none"));
      await expect(notice).toHaveJSProperty("closedBy", "none");
    } else {
      await personalize.click();
    }
    await dismiss();
    await expect(notice).toBeHidden();
    await push(page, "/carrito");
    await page.reload();
    const preferences = page.getByRole("button", { name: "Preferencias de cookies" });
    await expect(preferences).toBeVisible();
    await expect(notice).toBeHidden();
    await preferences.click();
    await expect(analytics).not.toBeChecked();
    await expect(recording).not.toBeChecked();
    await notice.getByRole("button", { name: "Cancelar" }).click();
    await expect(preferences).toBeFocused();
    expect(
      await page.evaluate(() => [
        localStorage.getItem("gp-analytics-consent-v1"),
        localStorage.getItem("gp-clarity-consent-v1"),
      ])
    ).toEqual([null, null]);
    expect(wire.calls).toHaveLength(0);
    expect(wire.gaScripts).toHaveLength(0);

    await preferences.click();
    await savePreferences(page, { analytics: true, recording: false });
    await expect.poll(() => wire.google).toEqual(["page_view"]);
    await preferences.click();
    await analytics.uncheck();
    await recording.check();
    await dismiss();
    await expect(notice).toBeHidden();
    await expect(preferences).toBeFocused();
    await preferences.click();
    await expect(analytics).toBeChecked();
    await expect(recording).not.toBeChecked();
    expect(wire.gaScripts).toHaveLength(1);
    expect(wire.calls).toHaveLength(0);
    await wire.assertSafe();
  });
}

test("the public product and its SEO metadata remain in the initial HTML", async ({ request }) => {
  const response = await request.get("http://localhost:3419/productos/mouse-cart-e2e");
  expect(response.ok()).toBe(true);
  const html = await response.text();
  expect(html).toMatch(/<h1[^>]*>Mouse Cart E2E<\/h1>/);
  expect(html).toContain('rel="canonical" href="https://gamerperu.com/productos/mouse-cart-e2e"');
  expect(html).toContain('type="application/ld+json"');
  expect(html).not.toMatch(/<dialog\b[^>]*\sopen(?:\s|=|>)/);
});

test("old GA4 consent does not grant recordings and the official replay reveals only marked public leaves", async ({
  context,
  page,
}, info) => {
  const wire = await capture(context);
  await page.addInitScript(() => {
    localStorage.setItem("gp-cookie-notice", "2026-10-01");
    localStorage.setItem("gp-analytics-consent-v1", "granted");
  });
  await page.goto(origin + "/productos/" + slug);
  await expect(page.getByRole("heading", { name: productName, exact: true })).toBeVisible();
  await expect.poll(() => wire.google).toContain("page_view");
  await expect(page.getByRole("button", { name: "Configurar cookies" })).toBeVisible();
  expect(wire.calls).toEqual([]);
  await page.evaluate((secret) => {
    const paragraph = document.createElement("p");
    paragraph.textContent = secret;
    paragraph.id = "control-privado";
    const account = document.createElement("a");
    account.href = "/cuenta?email=" + secret + "@example.test";
    account.textContent = secret;
    paragraph.append(account);
    document.querySelector("main")!.prepend(paragraph);
  }, privateText);
  await page.getByRole("button", { name: "Configurar cookies" }).click();
  await expect(page.getByRole("checkbox", { name: preferenceLabels.analytics })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: preferenceLabels.recording })).not.toBeChecked();
  await savePreferences(page, { recording: true });
  await waitForSdk(page);
  const price = (await page.getByTestId("selling-price").innerText()).trim();
  const allowed = [
    productName,
    "Gamer Perú Cart QA",
    price,
    "49 g",
    publicImage,
    "Añadir al carrito",
  ];
  expect(price).not.toBe("");
  await expect
    .poll(() => {
      const replay = wire
        .uploads()
        .map(({ replayData }) => replayData)
        .join("\n");
      return allowed.filter((value) => replay.includes(value));
    })
    .toEqual(allowed);
  await expect(page.locator("html")).toHaveAttribute("data-clarity-mask", "true");
  await expect(page.locator("#control-privado")).toContainText(privateText);
  expect(
    await page
      .locator('[data-clarity-unmask="true"]')
      .evaluateAll((nodes) =>
        nodes.filter((node) => node.childElementCount > 0).map((node) => node.tagName)
      )
  ).toEqual([]);
  await wire.assertSafe();
  await info.attach("replay-verification", {
    body: JSON.stringify({ publicValuesInReplay: allowed, privateMarkers: 0 }),
    contentType: "application/json",
  });
});

test("catalog filters, category, brand, product variant and cart stay in the public SPA", async ({
  context,
  page,
}) => {
  const wire = await capture(context);
  await openHome(page);
  await waitForSdk(page);
  const paths = [
    "/productos?sort=precio-menor&precio_max=200",
    "/categorias/cart-qa",
    "/marcas/gamer-peru-cart-qa",
    "/productos/mouse-cart-e2e",
  ];
  for (const path of paths) {
    await push(page, path);
    await customEvent(page, "route-checked");
    await expect
      .poll(() => wire.uploads().some(({ envelope }) => envelope.includes(origin + path)), {
        timeout: 8000,
      })
      .toBe(true);
  }
  await page.getByRole("radio", { name: /Blanco/ }).click();
  const whiteVariant = "/productos/mouse-cart-e2e?color=blanco-8k";
  await expect(page).toHaveURL(origin + whiteVariant);
  await expect(page.locator("html")).toHaveAttribute("data-test-document", "original");
  await customEvent(page, "variant-checked");
  await expect
    .poll(() => wire.uploads().some(({ envelope }) => envelope.includes(origin + whiteVariant)))
    .toBe(true);
  await push(page, "/carrito");
  await customEvent(page, "cart-checked");
  await expect
    .poll(() => wire.uploads().some(({ envelope }) => envelope.includes(origin + "/carrito")))
    .toBe(true);
  expect(wire.google).toEqual([]);
  await wire.assertSafe();
});

test("submitting a search by clicking all results keeps the private term out of telemetry", async ({
  context,
  page,
}) => {
  const wire = await capture(context);
  await openHome(page);
  await waitForSdk(page);
  await expect.poll(() => wire.uploads().some(({ replay }) => replay)).toBe(true);
  await page.locator('a[href="/buscar"]').filter({ visible: true }).first().click();
  await page.getByRole("searchbox", { name: "Término de búsqueda" }).fill(privateMarker);
  await page.getByText(/Ver todos los resultados para/).click();
  await expect(page).toHaveURL(origin + "/buscar?q=" + privateMarker);
  await expect(page.locator("#gp-clarity")).toHaveCount(0);
  await page.waitForTimeout(1800);
  await wire.assertSafe();
});

test("loaded label stops before sensitive URLs and private documents", async ({
  context,
  page,
}) => {
  const wire = await capture(context);
  await openHome(page);
  await waitForSdk(page);
  await expect.poll(() => wire.uploads().some(({ replay }) => replay)).toBe(true);
  await page.locator('a[href="/buscar"]').filter({ visible: true }).first().click();
  await page.getByRole("searchbox", { name: "Término de búsqueda" }).fill(privateMarker);
  await customEvent(page, before);
  await expect.poll(() => wire.uploads().some(({ wire }) => wire.includes(before))).toBe(true);
  await wire.assertSafe();
  await page
    .getByRole("button", { name: "Cerrar búsqueda" })
    .filter({ visible: true })
    .first()
    .click();
  await page.evaluate((value) => {
    const input = document.createElement("input");
    input.setAttribute("data-clarity-mask", "true");
    input.value = value;
    document.body.append(input);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    history.pushState(null, "", "/?token=" + value);
  }, privateMarker);
  await expect(page).toHaveURL(origin + "/?token=" + privateMarker);
  await expect.poll(() => page.locator("html").getAttribute("data-test-document")).toBeNull();
  expect(await page.locator("#gp-clarity").count()).toBe(0);
  await page.goto(origin + "/checkout");
  expect(await page.locator("#gp-clarity").count()).toBe(0);
  await page.goto(origin + "/");
  await waitForSdk(page);
  await push(page, "/buscar?q=" + privateMarker, true);
  expect(await page.locator("#gp-clarity").count()).toBe(0);
  await page.waitForLoadState("load");
  await page
    .getByRole("link", { name: /Gamer\s*Perú.*Inicio/i })
    .filter({ visible: true })
    .first()
    .click();
  await expect(page).toHaveURL(origin + "/");
  expect(await page.evaluate(() => document.referrer)).toBe("");
  await waitForSdk(page);
  await wire.assertSafe();
});

for (const [held, destination] of [
  ["loader", "/buscar?q=" + privateMarker],
  ["runtime", "/checkout"],
  ["runtime", "/checkout/confirmacion/GP-" + privateMarker],
  ["runtime", "/checkout/recuperar#pedido=GP-" + privateMarker + "&token=" + privateMarker],
] as const) {
  test(
    "a delayed " + held + " cannot start in " + destination.replace(/[?#].*/, ""),
    async ({ context, page }) => {
      const wire = await capture(context, held);
      try {
        await openHome(page);
        const requestPath = held === "loader" ? "/tag/zzjvfkqnx4" : new URL(sdkUrl).pathname;
        await expect.poll(() => wire.calls.some(({ path }) => path === requestPath)).toBe(true);
        const landingPath = destination.replace(/#.*/, "");
        await push(page, destination, true, landingPath);
        if (destination !== landingPath) {
          // The recovery form consumes the fragment and removes it from the address bar.
          await expect(page.getByRole("button", { name: "Abrir mi pedido" })).toBeVisible();
        }
        wire.resume();
        await expect(page.locator("#gp-clarity")).toHaveCount(0);
        await page.waitForLoadState("load");
        expect(await page.evaluate(() => Boolean((window as StoreWindow).clarity))).toBe(false);
        expect(wire.uploads()).toHaveLength(0);
        await wire.assertSafe();
      } finally {
        wire.resume();
      }
    }
  );
}

test("revoking while runtime is in flight discards the start queue", async ({ context, page }) => {
  const wire = await capture(context, "runtime");
  try {
    await openHome(page);
    await expect
      .poll(() => wire.calls.some(({ path }) => path === new URL(sdkUrl).pathname))
      .toBe(true);
    await page.getByRole("button", { name: "Preferencias de cookies" }).click();
    await savePreferences(page, { recording: false });
    wire.resume();
    await expect(page.locator("#gp-clarity")).toHaveCount(0);
    await page.waitForTimeout(2200);
    expect(wire.uploads()).toHaveLength(0);
    await wire.assertSafe();
  } finally {
    wire.resume();
  }
});

test("a delayed runtime can finish on a public mobile SPA navigation", async ({
  context,
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const wire = await capture(context, "runtime");
  try {
    await openHome(page);
    await expect
      .poll(() => wire.calls.some(({ path }) => path === new URL(sdkUrl).pathname))
      .toBe(true);
    await push(page, "/carrito");
    expect(wire.uploads()).toHaveLength(0);
    wire.resume();
    await waitForSdk(page);
    await expect
      .poll(() =>
        wire
          .uploads()
          .some(({ envelope, replay }) => replay && envelope.includes(origin + "/carrito"))
      )
      .toBe(true);
    await wire.assertSafe();
  } finally {
    wire.resume();
  }
});
