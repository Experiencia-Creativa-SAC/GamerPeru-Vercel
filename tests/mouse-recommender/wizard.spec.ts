import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  MOUSE_CATALOG_ENDPOINT as catalogPath,
  MOUSE_CATALOG_REFRESH_RETRY_SECONDS,
  MOUSE_RECOMMENDER_PATH as wizardPath,
} from "../../src/lib/mouse-recommender/model";

const liveRoot = "https://gamerperu.com";
const privacyToken = "18,42";

async function acceptCookies(page: Page) {
  const button = page.getByRole("button", { name: "Aceptar cookies", exact: true });
  await button.click();
  await expect(button).toBeHidden();
}

async function next(page: Page) {
  await page.getByRole("button", { name: "Continuar" }).click();
}

async function fillAnswers(page: Page) {
  await page.getByLabel("Largo de la mano (opcional)", { exact: true }).fill(privacyToken);
  await next(page);
  await expect(page.getByRole("heading", { name: "¿Cómo agarras el mouse?" })).toBeFocused();
  await page.getByRole("radio", { name: "Claw Dedos arqueados" }).check();
  await page.getByRole("radio", { name: "Derecha", exact: true }).check();
  await next(page);
  await page.getByRole("radio", { name: "Simétrica", exact: true }).check();
  await page.getByRole("radio", { name: "Uso mixto / MOBA" }).check();
  await next(page);
}

test("guía, cuatro pasos, imágenes directas, resultados, edición y reinicio", async ({
  page,
}, info) => {
  const loads: string[] = [];
  const transformations: string[] = [];
  page.on("request", (req) => {
    if (new URL(req.url()).pathname === catalogPath) loads.push(req.url());
    if (/imagedelivery\.net|\/cdn-cgi\/image\/|\/_next\/image/.test(req.url())) {
      transformations.push(req.url());
    }
  });
  await page.goto(wizardPath);

  if (info.project.name === "mobile") {
    for (const width of [360, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width
      );
    }
    await page.setViewportSize({ width: 390, height: 844 });
  }
  const tool = page.getByTestId("mouse-recommender");
  const screenshot = (name: string) =>
    tool.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
  await expect(page.getByRole("heading", { name: "Mide tu mano" })).toBeVisible();
  await expect(
    page.getByText("Medir tu mano es opcional y orientativo.", { exact: false })
  ).toBeVisible();
  await expect(tool.getByLabel(/ancho de la mano/i)).toHaveCount(0);
  await next(page);
  await expect(page.getByRole("heading", { name: "¿Cómo agarras el mouse?" })).toBeVisible();
  await tool.getByRole("button", { name: "Atrás", exact: true }).click();
  await page.getByLabel("Largo de la mano (opcional)", { exact: true }).fill("99");
  await next(page);
  await expect(page.getByText("Escribe un largo entre 7 y 35 cm.")).toBeVisible();
  await expect(page.getByLabel("Largo de la mano (opcional)", { exact: true })).toBeFocused();
  await page.getByLabel("Largo de la mano (opcional)", { exact: true }).fill(privacyToken);
  await screenshot("01-medicion");

  await next(page);
  await expect(page.getByRole("heading", { name: "¿Cómo agarras el mouse?" })).toBeFocused();
  const claw = page.getByRole("radio", { name: "Claw Dedos arqueados" });
  await claw.focus();
  await page.keyboard.press("Space");
  await expect(claw).toBeChecked();
  await page.getByRole("radio", { name: "Derecha", exact: true }).check();
  await screenshot("02-agarre");

  await next(page);
  await page.getByRole("radio", { name: "Simétrica", exact: true }).check();
  await page.getByRole("radio", { name: "Uso mixto / MOBA" }).check();
  await screenshot("03-preferencias");

  await next(page);
  await page.getByLabel("Presupuesto máximo (opcional)").fill("400");
  await screenshot("04-presupuesto");
  expect(loads).toHaveLength(0);
  const received = page.waitForResponse(
    (response) => new URL(response.url()).pathname === catalogPath
  );
  await page.getByRole("button", { name: "Ver resultados" }).click();
  const response = await received;
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toBe("no-store");
  const catalog = await response.json();
  expect(catalog.offers).toHaveLength(8);
  expect(catalog.offers.every((offer: { inStock: boolean }) => offer.inStock)).toBe(true);
  expect(JSON.stringify(catalog)).not.toMatch(
    /costCents|private|archivado|ambiguas|borrador|quantity/
  );
  expect(
    catalog.offers.find(
      (offer: { variant: string; model: string }) =>
        offer.model === "ATK A9 Plus 2.0" && offer.variant === "Blanco"
    )
  ).toMatchObject({ priceCents: 19500 });
  const resultLinks = tool.getByRole("link", { name: /^Ver producto / });
  await expect(resultLinks).toHaveCount(3);
  await expect(resultLinks.first()).toHaveAttribute(
    "href",
    "/productos/mchose-a7-v3-pro?color=blanco"
  );
  await expect(tool.getByText(/Falta confirmar el ajuste con tu agarre/).first()).toBeVisible();
  for (const image of await tool.locator("img").all()) {
    expect(await image.getAttribute("src")).toMatch(/^https:\/\/cdn\.gamerperu\.com\//);
    await expect
      .poll(() => image.evaluate((node) => (node as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
  }
  await screenshot("05-resultados");
  expect(transformations).toEqual([]);

  await page.getByRole("button", { name: "Editar respuestas" }).click();
  await expect(page.getByLabel("Largo de la mano (opcional)", { exact: true })).toHaveValue(
    privacyToken
  );
  await next(page);
  await next(page);
  await next(page);
  await page.getByLabel("Presupuesto máximo (opcional)").fill("150");
  await page.getByRole("button", { name: "Ver resultados" }).click();
  await expect(
    tool.getByText("No encontramos mouses disponibles dentro de tu presupuesto.")
  ).toBeVisible();
  expect(loads).toHaveLength(1);
  await tool.getByRole("button", { name: "Reiniciar" }).click();
  await expect(page.getByLabel("Largo de la mano (opcional)", { exact: true })).toHaveValue("");
  expect(new URL(page.url()).search).toBe("");
});

test("HTML inicial, canonical, enlaces de variante y regresiones comerciales sin pedidos", async ({
  page,
  request,
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
  try {
    const html = await context.newPage();
    await html.goto(wizardPath + "?fuente=qa");
    await expect(
      html.getByRole("heading", { name: "Encuentra tu próximo mouse gaming" })
    ).toBeVisible();
    await expect(html.getByRole("heading", { name: "Cómo elegimos las opciones" })).toBeVisible();
    await expect(html.locator("link[rel=canonical]")).toHaveAttribute(
      "href",
      liveRoot + wizardPath
    );
    await expect(html.getByRole("link", { name: "Guía de compra de mouses" })).toHaveAttribute(
      "href",
      "/guia-de-compra/mouses"
    );
    await expect(html.getByRole("link", { name: "Catálogo de mouses gaming" })).toHaveAttribute(
      "href",
      "/categorias/mouses"
    );
  } finally {
    await context.close();
  }

  expect((await request.get(catalogPath + "?medida=18")).status()).toBe(400);
  expect((await request.post(catalogPath, { data: { medida: 18 } })).status()).toBe(405);
  expect(await (await request.get("/sitemap.xml")).text()).toContain(liveRoot + wizardPath);
  for (const path of ["/guia-de-compra/mouses", "/categorias/mouses"]) {
    expect(await (await request.get(path)).text()).toContain('href="' + wizardPath + '"');
  }
  await page.goto("/productos/atk-a9-plus-2-0?color=blanco");
  await expect(page.getByTestId("variant-sku")).toContainText("ATK-A9-PLUS-2.0-WHITE");
  await expect(page.getByTestId("pdp-add-to-cart-button")).toBeEnabled();
  const cart = await page.goto("/carrito");
  expect(cart?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Tu carrito está vacío" }).first()).toBeVisible();
  const checkout = await page.goto("/checkout");
  expect(checkout?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Tu carrito está vacío" }).first()).toBeVisible();
  await page.goto("/productos/atk-a9-plus-2-0?color=blanco");
  await page.getByTestId("pdp-add-to-cart-button").click();
  await expect(page.getByText("Producto añadido al carrito", { exact: true })).toBeAttached();
  await page.goto("/carrito");
  await expect(page.getByTestId("cart-checkout-button")).toBeVisible();
  await page.goto("/checkout");
  await expect(page.getByRole("heading", { name: "Finalizar compra" })).toBeVisible();
  await page.goto("/carrito");
  await page
    .getByRole("button", { name: /Quitar ATK A9 Plus 2.0 del carrito/ })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: "Tu carrito está vacío" }).first()).toBeVisible();
  const merchant = await request.get("/feeds/google-merchant.xml");
  expect(merchant.status()).toBe(200);
  expect(await merchant.text()).toContain("195.00 PEN");
  expect((await (await request.get("/manifest.webmanifest")).json()).display).toBe("standalone");
});

for (const failures of [1, 2]) {
  test(`recupera el catálogo después de ${failures} respuestas de actualización`, async ({
    page,
  }) => {
    let requests = 0;
    await page.route(`**${catalogPath}`, (route) => {
      requests += 1;
      if (requests > failures) return route.continue();
      return route.fulfill({
        status: 503,
        headers: { "Retry-After": String(MOUSE_CATALOG_REFRESH_RETRY_SECONDS) },
        json: { error: "La disponibilidad no se pudo comprobar." },
      });
    });
    await page.goto(wizardPath);
    await fillAnswers(page);
    await page.getByLabel("Presupuesto máximo (opcional)").fill("400");
    await page.getByRole("button", { name: "Ver resultados" }).click();

    const tool = page.getByTestId("mouse-recommender");
    const retry = tool.getByRole("button", { name: "Reintentar", exact: true });
    const results = tool.getByRole("link", { name: /^Ver producto / });
    if (failures === 1) {
      await expect(tool.getByText("Consultando precios y disponibilidad…")).toBeVisible();
      await expect(retry).toHaveCount(0);
    } else {
      await expect(retry).toBeVisible();
      await expect(results).toHaveCount(0);
      expect(requests).toBe(2);
      await retry.click();
    }
    await expect(results).toHaveCount(3);
    await expect(retry).toHaveCount(0);
    expect(requests).toBe(failures + 1);
  });
}

test("al entrar desde el catálogo, no hay valores privados en SDK, telemetría, URL ni almacenamiento", async ({
  browser,
  baseURL,
}, info) => {
  if (!baseURL) throw new Error("Missing isolated origin");
  const sdkRoot = process.env.GP_MOUSE_TEST_SDK;
  if (!sdkRoot) throw new Error("Supply the official SDK artifacts with GP_MOUSE_TEST_SDK");
  const { runtimeUrl } = JSON.parse(await readFile(join(sdkRoot, "sdk.json"), "utf8")) as {
    runtimeUrl: string;
  };
  const scripts = new Map([
    ["https://www.googletagmanager.com/gtag/js?id=G-QE4QC03W0Z", "gtag.js"],
    ["https://www.clarity.ms/tag/zzjvfkqnx4", "tag.js"],
    [runtimeUrl, "runtime.js"],
  ]);
  const context = await browser.newContext({
    serviceWorkers: "block",
    ...(info.project.name === "mobile"
      ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
      : {}),
  });
  const network: { path: string; from: string; leaked: boolean }[] = [];
  let pending = false;
  let lateClarityRequest = false;
  let releaseLateScript: (() => void) | undefined;
  let waitForNavigation: Promise<void> | undefined;
  await context.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const from = (() => {
      const frame = req.frame().url();
      return frame.startsWith("https://") ? new URL(frame).pathname : "";
    })();
    if (url.origin === liveRoot) {
      if (req.method() !== "GET") return route.abort();
      const local = new URL(url.pathname + url.search, baseURL);
      const response = await route.fetch({ url: local.href, maxRedirects: 0 });
      return route.fulfill({ response });
    }

    const allHeaders = await req.allHeaders();
    const material = [url.href, req.postData(), JSON.stringify(allHeaders)].join(" ");
    network.push({
      path: url.hostname + url.pathname,
      from,
      leaked: /18(?:[,.]|%2[cCeE])42|budget=186/i.test(material),
    });
    if (url.hostname === "cdn.gamerperu.com") return route.abort();
    const script = scripts.get(url.href);
    if (script) {
      if (pending && url.href.includes("clarity.ms/tag/")) {
        lateClarityRequest = true;
        await waitForNavigation;
      }
      return route
        .fulfill({ contentType: "text/javascript", body: await readFile(join(sdkRoot, script)) })
        .catch(() => {});
    }
    return route.fulfill({ status: 204 });
  });

  try {
    for (const slow of [false, true]) {
      pending = slow;
      lateClarityRequest = false;
      waitForNavigation = new Promise((resolve) => {
        releaseLateScript = resolve;
      });
      const page = await context.newPage();
      await page.goto(liveRoot + "/categorias/mouses", { waitUntil: "domcontentloaded" });
      if (!slow) {
        await acceptCookies(page);
      }
      await expect(page.locator("#gp-ga4")).toHaveCount(1);
      await expect(page.locator("#gp-clarity")).toHaveCount(1);
      if (!slow) {
        await expect
          .poll(() =>
            page.evaluate(() =>
              Boolean((window as Window & { clarity?: { v?: unknown } }).clarity?.v)
            )
          )
          .toBe(true);
      }
      if (slow) await expect.poll(() => lateClarityRequest).toBe(true);
      await page.getByRole("link", { name: "Recomendador de mouses", exact: true }).click();
      await page.waitForURL(liveRoot + wizardPath);
      releaseLateScript?.();
      expect(await page.evaluate(() => document.referrer)).not.toContain(privacyToken);
      await expect(page.locator("#gp-ga4, #gp-clarity")).toHaveCount(0);
      await fillAnswers(page);
      await page.getByLabel("Presupuesto máximo (opcional)").fill("186,17");
      await page.getByRole("button", { name: "Ver resultados" }).click();
      await expect(
        page.getByTestId("mouse-recommender").getByRole("link", { name: /^Ver producto / })
      ).toHaveCount(1);
      const storage = await page.evaluate(() =>
        JSON.stringify([localStorage, sessionStorage, document.cookie])
      );
      expect(storage).not.toMatch(/18[,.]42|186[,.]17/);
      expect(page.url()).toBe(liveRoot + wizardPath);
      await page
        .getByTestId("mouse-recommender")
        .getByRole("link", { name: /^Ver producto / })
        .first()
        .click();
      await page.waitForURL(/\/productos\/jinms-x7-ultra-black\?color=negro$/);
      expect(await page.evaluate(() => document.referrer)).toBe("");
      await page.close();
    }
    expect(network.some(({ path }) => path === "www.googletagmanager.com/gtag/js")).toBe(true);
    expect(network.some(({ path }) => path === "www.clarity.ms/tag/zzjvfkqnx4")).toBe(true);
    expect(
      network.filter(
        ({ from, path }) => from === wizardPath && !path.startsWith("cdn.gamerperu.com/")
      )
    ).toEqual([]);
    expect(network.some(({ leaked }) => leaked)).toBe(false);
    await info.attach("privacy-network", {
      body: JSON.stringify(network, null, 2),
      contentType: "application/json",
    });
  } finally {
    releaseLateScript?.();
    await context.close();
  }
});
