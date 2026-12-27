import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type BrowserContext } from "@playwright/test";

const origin = "https://gamerperu.com";
const local = "http://localhost:3419";
const id = "G-QE4QC03W0Z";
const fixture = "/productos/mouse-cart-e2e";
const marker = "ga4-private-fixture";
const accept = "Aceptar cookies analíticas";
const sdk = readFileSync(process.env.GA4_SDK_PATH!);

test.setTimeout(75000);
test.use({ serviceWorkers: "block" });

async function capture(context: BrowserContext) {
  const hits: Record<string, string>[] = [];
  const external: string[] = [];
  const leaks: string[] = [];
  let scripts = 0;
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin || url.origin === local) {
      if (!["GET", "HEAD"].includes(request.method())) return route.abort();
      const response = await route.fetch({
        url: local + url.pathname + url.search,
        maxRedirects: 0,
      });
      return route.fulfill({ response });
    }

    const payload = [
      request.url(),
      request.postData() ?? "",
      JSON.stringify(await request.allHeaders()),
    ].join("\n");
    if (payload.includes(marker) || decodeURIComponentSafe(payload).includes(marker))
      leaks.push(url.hostname);
    if (
      url.href === "https://www.googletagmanager.com/gtag/js?id=" + id &&
      request.resourceType() === "script"
    ) {
      scripts++;
      return route.fulfill({ contentType: "text/javascript", body: sdk });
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
  return { hits, leaks, external, scripts: () => scripts };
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
  await expect(page.getByRole("button", { name: accept })).toBeVisible();
  expect(wire.scripts()).toBe(0);
  expect(wire.hits).toHaveLength(0);
  await page.evaluate((text) => {
    document.title = text;
  }, marker);
  await page.getByRole("button", { name: accept }).click();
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
  await page.getByRole("button", { name: "Rechazar cookies analíticas" }).click();
  const count = wire.hits.length;
  await page.getByTestId("whatsapp-button").click();
  await page.reload();
  await page.goto(origin + "/checkout/recuperar?pedido=" + marker);
  await page.waitForTimeout(6000);
  expect(wire.hits).toHaveLength(count);
  expect(wire.scripts()).toBe(2);
});

test("revocation stops transport even with an SDK batch pending", async ({
  context,
  page,
}, info) => {
  const wire = await capture(context);
  await page.goto(origin + "/legal/devoluciones?sentinel=" + marker);
  await page.getByRole("button", { name: accept }).click();
  await expect.poll(() => wire.hits.map((h) => h.en)).toEqual(["page_view"]);
  await page.getByTestId("whatsapp-button").click();
  await page.getByRole("button", { name: "Preferencias de cookies" }).click();
  await page.getByRole("button", { name: "Rechazar cookies analíticas" }).click();
  expect(await page.evaluate((key) => window[`ga-disable-${key}`], id)).toBe(true);
  expect(wire.hits.map((hit) => hit.en)).toEqual(["page_view"]);
  const boundary = wire.hits.length;
  // GA4 may release an already-buffered batch several seconds later.
  await page.waitForTimeout(6500);
  const later = wire.hits.slice(boundary).map(({ en, dl, dt }) => ({ en, dl, dt }));
  await info.attach("after-revocation", {
    body: JSON.stringify(later),
    contentType: "application/json",
  });
  expect(wire.leaks).toEqual([]);
  expect(later).toEqual([]);
});
