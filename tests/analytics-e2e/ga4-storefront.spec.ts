import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import postgres from "postgres";
import { ANONYMOUS_CART_COOKIE_NAME_PROD } from "../../src/lib/cart/constants";
import { assertLocalDatabaseTarget } from "../../src/lib/admin/test-target-guard";
import { cookieDialog, savePreferences } from "./cookie-preferences";

const db = postgres(assertLocalDatabaseTarget(process.env.DATABASE_URL), { max: 1 });
const productionOrigin = "https://gamerperu.com";
const localOrigin = "http://localhost:3419";
const fixturePath = "/productos/mouse-cart-e2e";
const sensitive = "privado-ga4";
const testMeasurementId = process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID ?? "G-TESTGA4";

async function isolateNetwork(context: BrowserContext) {
  const analytics: string[] = [];
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname === "www.googletagmanager.com") {
      analytics.push(url.pathname + url.search);
      await route.fulfill({
        contentType: "application/javascript",
        body: "/* Offline GA4 test stub. */",
      });
      return;
    }
    if (url.origin === localOrigin) {
      await route.continue();
      return;
    }
    if (url.origin !== productionOrigin) {
      await route.abort();
      return;
    }
    const headers = { ...request.headers() };
    if (headers.origin === productionOrigin) headers.origin = localOrigin;
    if (headers.referer?.startsWith(productionOrigin)) {
      headers.referer = headers.referer.replace(productionOrigin, localOrigin);
    }
    try {
      const response = await route.fetch({
        url: localOrigin + url.pathname + url.search,
        headers,
        maxRedirects: 0,
      });
      const returned = response.headers();
      if (returned.location?.startsWith(localOrigin)) {
        returned.location = returned.location.replace(localOrigin, url.origin);
      }
      await route.fulfill({ response, headers: returned });
    } catch (error) {
      // Keep network interception in place until the test browser is closed.
      if (
        !(error instanceof Error) ||
        !/Test ended|Target page, context or browser has been closed|Fetch response has been disposed/.test(
          error.message
        )
      )
        throw error;
    }
  });
  return analytics;
}

async function commands(page: Page): Promise<[string, string, Record<string, unknown>][]> {
  return page.evaluate(() => {
    return (window.dataLayer ?? []).map((command) => Array.from(command as IArguments)) as [
      string,
      string,
      Record<string, unknown>,
    ][];
  });
}

async function events(page: Page) {
  return (await commands(page)).filter(([operation]) => operation === "event");
}

test.afterAll(async () => {
  await db.end();
});

test("local host cannot initialise the production tag even with analytics consent", async ({
  context,
  page,
}) => {
  const requests = await isolateNetwork(context);
  await context.addInitScript(() => localStorage.setItem("gp-analytics-consent-v1", "granted"));
  await page.goto("/");
  await expect(page.getByRole("contentinfo").first()).toBeVisible();
  expect(await commands(page)).toEqual([]);
  expect(requests).toEqual([]);
});

for (const mode of ["desktop", "mobile standalone"] as const) {
  test(`measures the storefront with explicit consent, ${mode}`, async ({ context, page }) => {
    const requests = await isolateNetwork(context);
    await context.addInitScript((standalone) => {
      localStorage.setItem("gp-cookie-notice", "2026-10-01");
      if (standalone) {
        const media = window.matchMedia.bind(window);
        window.matchMedia = (query) => {
          const result = media(query);
          if (query === "(display-mode: standalone)")
            Object.defineProperty(result, "matches", { value: true });
          return result;
        };
      }
    }, mode === "mobile standalone");
    await page.setViewportSize(
      mode === "desktop" ? { width: 1440, height: 900 } : { width: 390, height: 844 }
    );
    try {
      await page.goto(
        productionOrigin + fixturePath + "?correo=" + sensitive + "@example.test#" + sensitive
      );
      await expect(page.getByRole("button", { name: "Aceptar cookies" })).toBeVisible();
      expect(requests).toEqual([]);
      expect(await commands(page)).toEqual([]);

      await page.getByRole("button", { name: "Configurar cookies" }).click();
      await page.getByRole("button", { name: "Rechazar opcionales" }).click();
      await page.reload();
      await expect(page.getByRole("button", { name: "Aceptar cookies" })).toHaveCount(0);
      expect(requests).toEqual([]);
      expect(await events(page)).toEqual([]);

      await page.getByRole("button", { name: "Preferencias de cookies" }).click();
      await savePreferences(page, { analytics: true });
      await expect.poll(() => requests).toEqual(["/gtag/js?id=" + testMeasurementId]);
      await expect
        .poll(async () => (await events(page)).map((event) => event[1]))
        .toEqual(["page_view", "view_item"]);
      const initial = await events(page);
      const firstView = initial[0]![2];
      expect(firstView).toMatchObject({
        page_location: productionOrigin + "/productos",
        page_title: "Ficha de producto",
      });
      expect(JSON.stringify(await commands(page))).not.toContain(sensitive);
      expect(
        (await commands(page)).find(([operation]) => operation === "config")?.[2]
      ).toMatchObject({
        send_page_view: false,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
      });
      expect(
        (await commands(page)).find(
          ([operation, action]) => operation === "consent" && action === "update"
        )?.[2]
      ).toEqual({
        analytics_storage: "granted",
        ad_storage: "denied",
        ad_user_data: "denied",
        ad_personalization: "denied",
      });
      expect(initial[1]![2]).toMatchObject({
        currency: "PEN",
        value: 129.9,
        items: [{ item_id: "GP-CART-E2E-BLK", price: 129.9, quantity: 1 }],
      });
      await page.getByRole("radio", { name: /Blanco/ }).click();
      await expect
        .poll(async () => (await events(page)).at(-1)?.[2])
        .toMatchObject({
          items: [{ item_id: "GP-CART-E2E-WHT", price: 139.9 }],
        });
      await page.getByRole("radio", { name: /Negro/ }).click();
      await expect
        .poll(async () => (await events(page)).map((event) => event[1]))
        .toEqual(["page_view", "view_item", "view_item", "view_item"]);
      const productWhatsApp = page.getByTestId("pdp-whatsapp-button").first();
      await productWhatsApp.click();
      expect((await events(page)).at(-1)).toMatchObject([
        "event",
        "whatsapp_click",
        { whatsapp_source: "product" },
      ]);

      await expect(page.getByTestId("product-commerce-panel")).toHaveAttribute(
        "data-cart-status",
        "READY"
      );
      await page.getByTestId("pdp-add-to-cart-button").click();
      await expect
        .poll(async () => (await events(page)).some((event) => event[1] === "add_to_cart"))
        .toBe(true);
      const added = (await events(page)).find((event) => event[1] === "add_to_cart");
      expect(added?.[2]).toMatchObject({
        currency: "PEN",
        value: 129.9,
        items: [{ item_id: "GP-CART-E2E-BLK", quantity: 1 }],
      });
      const checkout = page.getByTestId("cart-drawer-checkout-button");
      await expect(checkout).toBeVisible();
      await checkout.click();
      await expect(page).toHaveURL(productionOrigin + "/checkout");
      await expect
        .poll(
          async () => (await events(page)).filter((event) => event[1] === "begin_checkout").length
        )
        .toBe(1);
      expect(
        (await events(page)).find((event) => event[1] === "begin_checkout")?.[2]
      ).toMatchObject({
        currency: "PEN",
        value: 129.9,
        items: [{ item_id: "GP-CART-E2E-BLK", quantity: 1 }],
      });

      await page.getByRole("link", { name: "Volver al carrito" }).click();
      await expect(page).toHaveURL(productionOrigin + "/carrito");
      // Checkout and the storefront are separate documents. This dataLayer starts at the cart.
      await expect
        .poll(async () => (await events(page)).map((event) => event[1]))
        .toEqual(["page_view"]);
      await page.getByTestId("whatsapp-button").click();
      expect((await events(page)).at(-1)).toMatchObject([
        "event",
        "whatsapp_click",
        { whatsapp_source: "cart" },
      ]);
      expect((await events(page)).map((event) => event[1])).toEqual([
        "page_view",
        "whatsapp_click",
      ]);
      const beforeRevoking = (await events(page)).length;
      await page.getByRole("button", { name: "Preferencias de cookies" }).click();
      await savePreferences(page, { analytics: false });
      const disabled = await page.evaluate(
        (id) => (window as unknown as Record<string, unknown>)["ga-disable-" + id],
        testMeasurementId
      );
      expect(disabled).toBe(true);
      await page.getByTestId("whatsapp-button").click();
      expect(await events(page)).toHaveLength(beforeRevoking);
      expect(requests).toHaveLength(3);
      expect(JSON.stringify(await commands(page))).not.toMatch(
        /wa\.me|customerEmail|orderNumber|privado-ga4|purchase/
      );
      if (mode === "mobile standalone") {
        expect(await page.evaluate(() => matchMedia("(display-mode: standalone)").matches)).toBe(
          true
        );
      }
    } finally {
      const cookie = (await context.cookies()).find(
        (cookie) => cookie.name === ANONYMOUS_CART_COOKIE_NAME_PROD
      );
      if (cookie) await db`DELETE FROM carts WHERE session_token=${cookie.value}`;
    }
  });
}

test("excludes private routes and does not count search parameters as pageviews", async ({
  context,
  page,
}) => {
  const requests = await isolateNetwork(context);
  await context.addInitScript(() => localStorage.setItem("gp-analytics-consent-v1", "granted"));
  await page.goto(productionOrigin + "/checkout/recuperar?pedido=GP-PRIVADO");
  expect(requests).toEqual([]);
  expect(await events(page)).toEqual([]);
  await page.goto(productionOrigin + "/buscar?q=" + sensitive);
  await expect.poll(async () => (await events(page)).length).toBe(1);
  if (process.env.NEXT_PUBLIC_CLARITY_PROJECT_ID) {
    const notice = cookieDialog(page);
    await expect(notice).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(notice).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem("gp-clarity-consent-v1"))).toBeNull();
  }
  await page.evaluate(() => history.pushState(history.state, "", "/buscar?q=segundo-privado"));
  await page.getByTestId("whatsapp-button").click();
  const rows = await events(page);
  expect(rows.map((entry) => entry[1])).toEqual(["page_view", "whatsapp_click"]);
  expect(rows[1]?.[2]).toMatchObject({ whatsapp_source: "general" });
  expect(JSON.stringify(rows)).not.toMatch(/privado|\?q=|GP-PRIVADO/);
});
