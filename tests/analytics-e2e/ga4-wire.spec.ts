import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type BrowserContext } from "@playwright/test";

import { loopbackPort, startLoopbackOrigin, storefrontOrigin as origin } from "./loopback-origin";
import { savePreferences } from "./cookie-preferences";
const id = "G-QE4QC03W0Z";
const fixture = "/productos/mouse-cart-e2e";
const marker = "ga4-private-fixture";
const privateMarker = "identificador-privado-ga4";
const personalize = "Personalizar preferencias";
const sdk = readFileSync(process.env.GA4_SDK_PATH!);

test.setTimeout(75000);
test.use({
  serviceWorkers: "block",
  ignoreHTTPSErrors: true,
  launchOptions: {
    args: [
      "--no-proxy-server",
      `--host-resolver-rules=MAP gamerperu.com 127.0.0.1:${loopbackPort}, EXCLUDE localhost, MAP * ~NOTFOUND`,
    ],
  },
});
let stopLoopback: () => Promise<void>;
test.beforeAll(async () => {
  stopLoopback = await startLoopbackOrigin();
});
test.afterAll(async () => {
  await stopLoopback?.();
});

// Fields observed in the pinned SDK. Unknown telemetry shapes require review.
const diagnosticFields = {
  "/a": new Set("id v t pid gtm cv rv tc tag_exp es e eid u ut h tr ti epr z".split(" ")),
  "/td": new Set(
    "id v t pid gtm seq exp dl tdp frm rtg slo hlo lst bt ct jsp jsm z mde fin mcc ncc csp img".split(
      " "
    )
  ),
};
async function sampleDiagnostics(context: BrowserContext, path: "/td" | "/a") {
  // Exercise both sampled branches of the unmodified SDK in these isolated contexts.
  await context.addInitScript((upper) => {
    const random = Math.random;
    Math.random = () =>
      upper ? 1 - Math.max(Number.EPSILON, random() * 0.000001) : random() * 0.000001;
  }, path === "/td");
}

async function capture(context: BrowserContext, scriptBarrier?: Promise<void>) {
  const hits: Record<string, string>[] = [];
  const external: string[] = [];
  const leaks: string[] = [];
  const diagnostics: { path: string; fields: string[]; location: string | null }[] = [];
  const privateReferrers: string[] = [];
  let scripts = 0;
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = await request.allHeaders();
    if (headers.referer?.includes(privateMarker)) privateReferrers.push(url.pathname);
    if (url.origin === origin) return route.continue();

    const payload = [request.url(), request.postData() ?? "", JSON.stringify(headers)].join("\n");
    const decoded = decodeURIComponentSafe(payload);
    if ([marker, privateMarker].some((token) => payload.includes(token) || decoded.includes(token)))
      leaks.push(url.hostname);
    if (
      url.href === "https://www.googletagmanager.com/gtag/js?id=" + id &&
      request.resourceType() === "script"
    ) {
      scripts++;
      if (scriptBarrier) await scriptBarrier;
      return route.fulfill({ contentType: "text/javascript", body: sdk });
    }
    if (
      url.origin === "https://www.googletagmanager.com" &&
      (url.pathname === "/td" || url.pathname === "/a")
    ) {
      const path = url.pathname;
      const fields = [...url.searchParams.keys()];
      const location = url.searchParams.get("dl");
      const safePaths = [
        "/",
        "/buscar",
        "/carrito",
        "/checkout",
        "/categorias/mouses",
        fixture,
      ].map((path) => "gamerperu.com" + path);
      diagnostics.push({ path, fields, location });
      if (
        !["GET", "POST"].includes(request.method()) ||
        request.postData() ||
        url.searchParams.get("id") !== id ||
        fields.some((key) => !diagnosticFields[path].has(key)) ||
        (location !== null && !safePaths.includes(location))
      ) {
        external.push(path + ": unexpected diagnostic payload");
      }
      return route.fulfill({ status: 204 });
    }
    if (url.hostname.endsWith(".google-analytics.com") && url.pathname === "/g/collect") {
      for (const row of (request.postData() ?? "").split("\n")) {
        const fields = new URLSearchParams(url.search);
        for (const [key, value] of new URLSearchParams(row)) fields.set(key, value);
        hits.push(Object.fromEntries(fields));
      }
      return route.fulfill({ status: 204 });
    }
    if (/google|doubleclick/i.test(url.hostname)) external.push(url.origin + url.pathname);
    return route.abort();
  });
  // Exercise the real click listener without opening the messaging app.
  await context.addInitScript(() => {
    document.addEventListener(
      "click",
      (event) => {
        const link = event.target instanceof Element && event.target.closest("a");
        if (
          link instanceof HTMLAnchorElement &&
          ["wa.me", "api.whatsapp.com"].includes(link.hostname)
        )
          event.preventDefault();
      },
      true
    );
  });
  return { hits, leaks, external, diagnostics, privateReferrers, scripts: () => scripts };
}

function decodeURIComponentSafe(value: string) {
  return decodeURIComponent(value.replace(/%(?![0-9a-f]{2})/gi, "%25"));
}

test.afterEach(async ({}, info) => {
  await info.attach("sdk-sha256", {
    body: createHash("sha256").update(sdk).digest("hex"),
    contentType: "text/plain",
  });
});

test("real tag keeps the initial URL, referrer, SPA navigation and reload private", async ({
  context,
  page,
}, info) => {
  const wire = await capture(context);
  // Keep a full same-origin document.referrer, including its query.
  await page.goto(origin + fixture + "?sensitive_test=" + marker + "&utm_source=" + marker, {
    referer: origin + "/checkout?customer=" + marker,
  });
  await expect(page.getByRole("button", { name: personalize })).toBeVisible();
  expect(wire.scripts()).toBe(0);
  expect(wire.diagnostics).toEqual([]);
  expect(wire.external).toEqual([]);
  expect(wire.hits).toHaveLength(0);
  await page.evaluate((text) => {
    document.title = text;
  }, marker);
  await page.getByRole("button", { name: personalize }).click();
  await savePreferences(page, { analytics: true });
  await expect.poll(() => wire.hits.map((h) => h.en), { timeout: 15000 }).toContain("view_item");
  await page.getByRole("radio", { name: /Blanco/ }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get("color")).toBeTruthy();
  await expect
    .poll(() => wire.hits.filter((h) => h.en === "view_item").length, { timeout: 15000 })
    .toBe(2);
  expect(wire.hits.filter((h) => h.en === "page_view")).toHaveLength(1);
  const variant = page.url();
  await page.reload();
  expect(page.url()).toBe(variant);
  await expect(page.getByRole("radio", { name: /Blanco/ })).toBeChecked();
  await expect
    .poll(() => wire.hits.filter((h) => h.en === "view_item").length, { timeout: 15000 })
    .toBe(3);
  await page.evaluate((token) => {
    history.pushState(history.state, "", "/buscar?q=" + token);
  }, marker);
  await page.getByTestId("whatsapp-button").click();
  await expect
    .poll(() => wire.hits.map((h) => h.en), { timeout: 15000 })
    .toContain("whatsapp_click");
  await page.evaluate((token) => {
    history.replaceState(history.state, "", "/buscar?q=" + token + "-filter");
  }, marker);
  await page.getByTestId("whatsapp-button").click();
  await expect
    .poll(() => wire.hits.filter((h) => h.en === "whatsapp_click").length, { timeout: 15000 })
    .toBe(2);

  await info.attach("intercepted-events", {
    body: JSON.stringify(wire.hits.map(({ en, dl, dr, dt }) => ({ en, dl, dr, dt }))),
    contentType: "application/json",
  });
  expect(wire.hits.filter((h) => h.en === "page_view").map((h) => h.dl)).toEqual([
    origin + "/productos",
    origin + "/productos",
    origin + "/buscar",
  ]);
  expect(wire.hits[0]).toMatchObject({ dr: origin + "/checkout", dt: "Ficha de producto" });
  expect(wire.hits.every((hit) => hit.tid === id)).toBe(true);
  expect(wire.leaks).toEqual([]);
  expect(wire.external).toEqual([]);
  await page.getByRole("button", { name: "Preferencias de cookies" }).click();
  await savePreferences(page, { analytics: false });
  const count = wire.hits.length;
  await page.getByTestId("whatsapp-button").click();
  await page.reload();
  await page.goto(origin + "/checkout/recuperar?pedido=" + marker);
  await page.waitForTimeout(6000);
  expect(wire.hits).toHaveLength(count);
  expect(wire.scripts()).toBe(2);
  expect(wire.external).toEqual([]);
  expect(wire.leaks).toEqual([]);
});

test("only the click generated before revocation may finish sending", async ({
  context,
  page,
}, info) => {
  await sampleDiagnostics(context, "/a");
  const wire = await capture(context);
  await page.goto(origin + "/buscar?q=" + marker);
  await page.getByRole("button", { name: personalize }).click();
  await savePreferences(page, { analytics: true });
  await expect.poll(() => wire.hits.map((h) => h.en)).toEqual(["page_view"]);
  const commands = () =>
    page.evaluate(() =>
      (window.dataLayer ?? []).map((command) => Array.from(command as IArguments))
    );
  const generated = async () =>
    (await commands())
      .filter(([op]) => op === "event")
      .map(([, event, params]) => [event, params.whatsapp_source]);
  await page.getByTestId("whatsapp-button").click();
  expect(await generated()).toEqual([
    ["page_view", undefined],
    ["whatsapp_click", "general"],
  ]);
  await page.getByRole("button", { name: "Preferencias de cookies" }).click();
  await savePreferences(page, { analytics: false });
  expect(await page.evaluate((key) => window[`ga-disable-${key}`], id)).toBe(true);
  const queuedBefore = await generated();
  const beforeDelivery = wire.hits.filter((h) => h.en === "whatsapp_click").length;
  // A later click would now carry "cart"; repeated clicks also catch duplicate emissions.
  await page.evaluate(() => history.pushState(null, "", "/carrito"));
  await page.getByTestId("whatsapp-button").click({ clickCount: 2 });
  await page.waitForTimeout(6500);
  expect(await generated()).toEqual(queuedBefore);
  const clicks = wire.hits.filter((h) => h.en === "whatsapp_click");
  expect(clicks.length).toBeGreaterThanOrEqual(beforeDelivery);
  expect(clicks.length).toBeLessThanOrEqual(1);
  for (const click of clicks)
    expect(click).toMatchObject({ "ep.whatsapp_source": "general", dl: origin + "/buscar" });
  expect(wire.hits.map((h) => h.en)).toEqual(["page_view", ...clicks.map(() => "whatsapp_click")]);
  const consent = (await commands())
    .filter(([op]) => op === "consent")
    .map(([, , fields]) => fields);
  expect(consent.map((c) => c.analytics_storage)).toEqual(["denied", "granted", "denied"]);
  for (const c of consent)
    expect(c).toMatchObject({
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
    });
  const config = (await commands()).find(([op]) => op === "config");
  expect(config?.[2]).toMatchObject({
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    send_page_view: false,
  });
  expect(wire.hits.every((h) => h.gcs === "G101" && h.tid === id)).toBe(true);
  await info.attach("consent-boundary", {
    body: JSON.stringify({
      beforeDelivery,
      delivered: clicks.length,
      generatedAfter: 0,
      auxiliary: wire.diagnostics,
    }),
    contentType: "application/json",
  });
  expect(wire.diagnostics.some((d) => d.path === "/a")).toBe(true);
  expect(wire.leaks).toEqual([]);
  expect(wire.external).toEqual([]);
});

const privateCases = [
  {
    name: "order confirmation",
    path: "/checkout/confirmacion/GP-" + privateMarker,
    final: "/checkout/confirmacion/GP-" + privateMarker,
  },
  { name: "account", path: "/cuenta/pedidos", final: "/auth/login" },
  { name: "administration", path: "/admin/orders", final: "/auth/login" },
];

for (const destination of privateCases) {
  for (const pending of [false, true]) {
    test(`opens a clean document for ${destination.name} with the tag ${pending ? "downloading" : "loaded"}`, async ({
      context,
      page,
    }, info) => {
      await sampleDiagnostics(context, "/td");
      let resume!: () => void;
      const barrier = new Promise<void>((resolve) => {
        resume = resolve;
      });
      const wire = await capture(context, pending ? barrier : undefined);
      const privateDocuments: { path: string; status: number; policy?: string }[] = [];
      page.on("response", (response) => {
        if (
          response.request().resourceType() === "document" &&
          [destination.path, destination.final].includes(new URL(response.url()).pathname)
        ) {
          privateDocuments.push({
            path: new URL(response.url()).pathname,
            status: response.status(),
            policy: response.headers()["referrer-policy"],
          });
        }
      });
      await page.goto(origin + "/buscar?q=" + marker);
      try {
        await page.getByRole("button", { name: personalize }).click();
        await savePreferences(page, { analytics: true });
        await expect.poll(wire.scripts).toBe(1);
        if (!pending) await expect.poll(() => wire.hits.map((h) => h.en)).toEqual(["page_view"]);
        // Use the real App Router, including its production RSC navigation and document boundary.
        // A synthetic confirmation identifier avoids a checkout write.
        await page.evaluate(
          (href) => {
            const app = window as typeof window & {
              next: { router: { push: (value: string) => void } };
            };
            document.documentElement.dataset.ga4Document = "public";
            app.next.router.push(href);
          },
          destination.path + "?token=" + privateMarker
        );
        await expect.poll(() => new URL(page.url()).pathname).toBe(destination.final);
        await expect(page.locator("html")).not.toHaveAttribute("data-ga4-document", "public");
      } finally {
        resume();
      }
      await expect.poll(() => privateDocuments.length).toBeGreaterThan(0);
      expect(privateDocuments).toContainEqual({
        path: destination.final,
        status: 200,
        policy: "no-referrer",
      });
      expect(await page.evaluate(() => typeof window.gtag)).toBe("undefined");
      expect(wire.scripts()).toBe(1);
      const order = destination.name === "order confirmation";
      const login = destination.final === "/auth/login";
      const publicPath = order ? "/categorias/mouses" : login ? "/" : "/buscar";
      const count = wire.hits.length;
      if (order) {
        await page.getByRole("link", { name: "Ir al catálogo" }).click();
      } else if (login) {
        await page.getByRole("link", { name: "Gamer Perú." }).click();
      } else {
        await page.waitForFunction(() =>
          Boolean((window as unknown as { next?: { router?: unknown } }).next?.router)
        );
        await page.evaluate((href) => {
          const app = window as typeof window & {
            next: { router: { push: (value: string) => void } };
          };
          document.documentElement.dataset.ga4Document = "private";
          app.next.router.push(href);
        }, publicPath);
      }
      await expect(page).toHaveURL(origin + publicPath);
      await expect(page.locator("html")).not.toHaveAttribute("data-ga4-document", "private");
      expect(await page.evaluate(() => document.referrer)).toBe("");
      await expect.poll(wire.scripts, { timeout: 15000 }).toBe(2);
      await expect.poll(() => wire.hits.length, { timeout: 15000 }).toBe(count + 1);
      expect(wire.hits.at(-1)).toMatchObject({
        en: "page_view",
        dl: origin + (order ? "/productos" : publicPath),
        tid: id,
      });
      expect(wire.hits.at(-1)?.dr ?? "").toBe("");
      await expect
        .poll(() => wire.diagnostics.some((d) => d.path === "/td"), { timeout: 10000 })
        .toBe(true);
      expect(wire.hits.every((hit) => hit.en === "page_view")).toBe(true);
      await info.attach("private-document-evidence", {
        body: JSON.stringify({
          pending,
          destination: destination.name,
          privateDocuments,
          privateReferrers: wire.privateReferrers,
          diagnosticPaths: wire.diagnostics.map((d) => [d.path, d.location]),
          attemptedViews: wire.hits.map((h) => h.dl),
          leaks: wire.leaks,
        }),
        contentType: "application/json",
      });
      expect(wire.privateReferrers).toEqual([]);
      expect(wire.leaks).toEqual([]);
      expect(wire.external).toEqual([]);
    });
  }
}
