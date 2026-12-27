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
if (!assets) throw new Error("CLARITY_TEST_ASSETS must point to the recorded SDK files.");
const tagUrl = "https://www.clarity.ms/tag/zzjvfkqnx4";
const sdkUrl = "https://scripts.clarity.ms/0.8.81-beta/clarity.js";
const tag = readFileSync(join(assets, "tag.js"));
const sdk = readFileSync(join(assets, "runtime.js"));
const ga = readFileSync(join(assets, "gtag.js"));
const gaId = "G-QE4QC03W0Z";
const locationMarker = "gp-home-private-synthetic";
const beforeEvent = "gp-home-consented-event";
const afterEvent = "gp-home-revoked-event";
const initialUrl = origin + "/";

type PrototypeWindow = Window & {
  clarity?: ((...args: unknown[]) => void) & { v?: string };
  navigation?: EventTarget;
  next?: { router: { push(href: string): void } };
};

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

let stopServer: () => Promise<void>;
test.beforeAll(async () => {
  stopServer = await startLoopbackOrigin();
});
test.afterAll(async () => {
  await stopServer?.();
});

async function capture(context: BrowserContext, waitForRuntime?: Promise<void>) {
  const traffic: {
    phase: string;
    path: string;
    sentBefore: boolean;
    sentAfter: boolean;
    private: boolean;
    events: number[];
  }[] = [];
  const gaEvents: string[] = [];
  let phase = "pre-consent";
  await context.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === origin) return route.continue();
    if (url.href === "https://www.googletagmanager.com/gtag/js?id=" + gaId) {
      return route.fulfill({ contentType: "application/javascript", body: ga });
    }
    if (url.hostname.endsWith(".google-analytics.com") && url.pathname === "/g/collect") {
      const bodies = (req.postData() ?? "").split("\n");
      for (const body of bodies) {
        const fields = new URLSearchParams(body);
        if ((fields.get("tid") ?? url.searchParams.get("tid")) === gaId)
          gaEvents.push(fields.get("en") ?? url.searchParams.get("en") ?? "");
      }
      return route.fulfill({ status: 204 });
    }
    if (!url.hostname.endsWith(".clarity.ms")) return route.abort();
    const headers = await req.allHeaders();
    const bytes = req.postDataBuffer() ?? Buffer.alloc(0);
    const text = (
      bytes[0] === 31 && bytes[1] === 139
        ? gunzipSync(bytes)
        : headers["content-encoding"] === "deflate"
          ? inflateSync(bytes)
          : bytes
    ).toString();
    const payload = url.pathname === "/collect" ? JSON.parse(text) : null;
    const wire = [req.url(), JSON.stringify(headers), text].join("\n");
    let decoded = wire;
    try {
      decoded = decodeURIComponent(wire.replace(/%(?![\da-f]{2})/gi, "%25"));
    } catch {
      // Keep the raw payload if it is not valid URL encoding.
    }
    traffic.push({
      phase,
      path: url.pathname,
      sentBefore: decoded.includes(beforeEvent),
      sentAfter: decoded.includes(afterEvent),
      private: decoded.includes(locationMarker),
      events: payload?.a?.map((row: unknown[]) => row[1]) ?? [],
    });
    if (url.href === tagUrl || url.href === sdkUrl) {
      if (url.href === sdkUrl && waitForRuntime) await waitForRuntime;
      return route.fulfill({
        contentType: "application/javascript",
        body: url.href === tagUrl ? tag : sdk,
      });
    }
    return route.fulfill({ status: 204 });
  });
  return {
    traffic,
    gaEvents,
    phase: (next: string) => {
      phase = next;
    },
  };
}

async function installLabControls(page: Page, guard: boolean) {
  await page.evaluate(
    ({ tagUrl, guard }) => {
      const client = window as PrototypeWindow;
      const storageKey = "gp-clarity-poc-consent";
      const container = document.createElement("aside");
      const mount = (label: string, action: () => void) => {
        const button = document.createElement("button");
        button.textContent = label;
        button.addEventListener("click", action);
        container.append(button);
      };
      const stop = () => client.clarity?.("stop");
      mount("Aceptar grabación de inicio (prueba)", () => {
        if (location.pathname !== "/" || location.search || location.hash || client.clarity) return;
        if (document.referrer && document.referrer !== location.origin + "/") return;
        localStorage.setItem(storageKey, "granted");
        document.documentElement.setAttribute("data-clarity-mask", "true");
        const queue: unknown[][] = [];
        client.clarity = Object.assign(
          (...args: unknown[]) => {
            queue.push(args);
          },
          { q: queue }
        );
        client.clarity("consentv2", { analytics_Storage: "granted", ad_Storage: "denied" });
        if (guard)
          client.navigation?.addEventListener("navigate", (event) => {
            const next = new URL(
              (event as Event & { destination: { url: string } }).destination.url
            );
            if (next.href !== location.origin + "/") stop();
          });
        const script = document.createElement("script");
        script.async = true;
        script.referrerPolicy = "no-referrer";
        script.src = tagUrl;
        document.head.append(script);
      });
      mount("Revocar grabación de inicio (prueba)", () => {
        localStorage.setItem(storageKey, "denied");
        stop();
      });
      container.style.cssText = "position:fixed;top:0;left:0;z-index:2147483647;background:white";
      document.body.append(container);
    },
    { tagUrl, guard }
  );
}

async function callEvent(page: Page, name: string) {
  await page.evaluate((value) => (window as PrototypeWindow).clarity?.("event", value), name);
}

test("independent homepage consent and stop bound new interactions after revocation", async ({
  context,
  page,
}, info) => {
  const wire = await capture(context);
  await page.goto(initialUrl);
  await page.getByRole("button", { name: "Aceptar cookies analíticas", exact: true }).click();
  await expect.poll(() => wire.gaEvents).toContain("page_view");
  await installLabControls(page, true);
  expect(wire.traffic).toEqual([]);
  wire.phase("clarity-consent");
  await page.getByRole("button", { name: "Aceptar grabación de inicio (prueba)" }).click();
  await page.waitForFunction(() => Boolean((window as PrototypeWindow).clarity?.v));
  await expect.poll(() => wire.traffic.some((hit) => hit.path === "/collect")).toBe(true);
  await callEvent(page, beforeEvent);
  wire.phase("revoked");
  await page.getByRole("button", { name: "Revocar grabación de inicio (prueba)" }).click();
  await callEvent(page, afterEvent);
  await page.getByRole("button", { name: "Preferencias de cookies" }).click();
  await page.waitForTimeout(2250);
  expect(wire.traffic.some((hit) => hit.path === "/c.gif")).toBe(true);
  expect(wire.traffic.some((hit) => hit.path === "/collect" && hit.sentBefore)).toBe(true);
  expect(wire.traffic.some((hit) => hit.sentAfter || hit.private)).toBe(false);
  expect(await page.evaluate(() => localStorage.getItem("gp-analytics-consent-v1"))).toBe(
    "granted"
  );
  await info.attach("homepage-traffic", {
    body: JSON.stringify(wire.traffic),
    contentType: "application/json",
  });
});

for (const pending of [false, true]) {
  test(
    pending
      ? "a pending SDK can inspect the next SPA URL"
      : "a running SDK can stop before the next SPA URL",
    async ({ context, page }, info) => {
      let release!: () => void;
      const barrier = new Promise<void>((resolve) => {
        release = resolve;
      });
      const wire = await capture(context, pending ? barrier : undefined);
      await page.goto(initialUrl);
      await expect(
        page.getByRole("button", { name: "Aceptar cookies analíticas", exact: true })
      ).toBeVisible();
      await installLabControls(page, true);
      expect(await page.evaluate(() => Boolean((window as PrototypeWindow).navigation))).toBe(true);
      wire.phase("clarity-consent");
      await page.getByRole("button", { name: "Aceptar grabación de inicio (prueba)" }).click();
      await expect
        .poll(() => wire.traffic.some((hit) => hit.path.includes("/clarity.js")))
        .toBe(true);
      if (!pending)
        await expect.poll(() => wire.traffic.some((hit) => hit.path === "/collect")).toBe(true);
      wire.phase("left-home");
      const started = Date.now();
      try {
        // Native Navigation API observer runs without preventing the actual App Router navigation.
        await page.evaluate((token) => {
          document.documentElement.dataset.clarityPocDocument = "inicio";
          (window as PrototypeWindow).next!.router.push("/buscar?q=" + token);
        }, locationMarker);
        await expect(page).toHaveURL(origin + "/buscar?q=" + locationMarker);
        await expect(page.locator("html")).toHaveAttribute("data-clarity-poc-document", "inicio");
      } finally {
        release();
      }
      const routeChangeMs = Date.now() - started;
      if (pending) {
        // Diagnostic assertion: the pending SDK can still attempt a request in the shared document.
        await expect
          .poll(() => wire.traffic.some((hit) => hit.path === "/collect" && hit.private), {
            timeout: 10_000,
          })
          .toBe(true);
      } else {
        await page.waitForTimeout(2250);
        expect(wire.traffic.some((hit) => hit.private)).toBe(false);
      }
      await info.attach("homepage-traffic", {
        body: JSON.stringify({ routeChangeMs, traffic: wire.traffic }),
        contentType: "application/json",
      });
    }
  );
}
