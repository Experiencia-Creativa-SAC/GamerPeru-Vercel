import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync, inflateSync } from "node:zlib";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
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
});
test.afterAll(async () => {
  await stopServer?.();
});

async function capture(context: BrowserContext, held?: "loader" | "runtime") {
  const calls: { path: string; wire: string; envelope: unknown[]; replay: boolean }[] = [];
  const google: string[] = [];
  let resume = () => {};
  const wait = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await context.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === origin) return route.continue();
    if (url.href === gaLoader)
      return route.fulfill({ contentType: "application/javascript", body: ga });
    if (url.hostname.endsWith(".google-analytics.com") && url.pathname === "/g/collect") {
      for (const row of (req.postData() ?? "").split("\n")) {
        const fields = new URLSearchParams(row);
        google.push(fields.get("en") ?? url.searchParams.get("en") ?? "");
      }
      return route.fulfill({ status: 204 });
    }
    if (!/(^|\.)clarity\.ms$|(^|\.)bing\.com$/.test(url.hostname)) return route.abort();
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
    resume,
    uploads: () => calls.filter(({ path }) => path === "/collect"),
    assertSafe: async () => {
      expect(
        calls
          .filter(({ wire }) => wire.toLowerCase().includes(privateMarker))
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

async function push(page: Page, path: string, newDocument = false) {
  await page.waitForFunction(() => (window as StoreWindow).next?.router);
  await page.evaluate((href) => (window as StoreWindow).next!.router.push(href), path);
  await expect(page).toHaveURL(origin + path);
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
  const acceptAnalytics = page.getByRole("button", {
    name: "Aceptar cookies analíticas",
    exact: true,
  });
  await expect(acceptAnalytics).toBeVisible();
  expect(wire.calls).toEqual([]);
  expect(wire.google).toEqual([]);
  await acceptAnalytics.click();
  await expect.poll(() => wire.google).toContain("page_view");
  expect(wire.calls).toEqual([]);
  await page.getByRole("button", { name: "Rechazar grabaciones" }).click();
  await expect(page.getByRole("region", { name: "Aviso de cookies" })).toBeHidden();
  expect(wire.calls).toEqual([]);
  await page.getByRole("button", { name: "Preferencias de cookies" }).click();
  await page.getByRole("button", { name: "Aceptar grabaciones", exact: true }).click();
  await waitForSdk(page);
  await expect.poll(() => wire.uploads().some(({ replay }) => replay)).toBe(true);
  expect((await context.cookies()).map(({ name }) => name)).toContain("_clck");
  await customEvent(page, before);
  await page.getByRole("button", { name: "Preferencias de cookies" }).click();
  await page.getByRole("button", { name: "Rechazar grabaciones" }).click();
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
    "a delayed " + held + " cannot start in " + destination.split("?")[0],
    async ({ context, page }) => {
      const wire = await capture(context, held);
      try {
        await openHome(page);
        const requestPath = held === "loader" ? "/tag/zzjvfkqnx4" : new URL(sdkUrl!).pathname;
        await expect.poll(() => wire.calls.some(({ path }) => path === requestPath)).toBe(true);
        await push(page, destination, true);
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
      .poll(() => wire.calls.some(({ path }) => path === new URL(sdkUrl!).pathname))
      .toBe(true);
    await page.getByRole("button", { name: "Preferencias de cookies" }).click();
    await page.getByRole("button", { name: "Rechazar grabaciones" }).click();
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
      .poll(() => wire.calls.some(({ path }) => path === new URL(sdkUrl!).pathname))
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
