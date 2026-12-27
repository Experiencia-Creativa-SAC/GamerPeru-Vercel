import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync, inflateSync } from "node:zlib";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  loopbackPort,
  startLoopbackOrigin,
  storefrontOrigin as origin,
} from "../analytics-e2e/loopback-origin";

const fixture = process.env.CLARITY_TEST_ASSETS;
if (!fixture) throw new Error("CLARITY_TEST_ASSETS must point to the downloaded SDK and loader.");
const tag = readFileSync(join(fixture, "tag.js"));
const sdk = readFileSync(join(fixture, "runtime.js"));
const tagUrl = "https://www.clarity.ms/tag/zzjvfkqnx4";
const sdkUrl = "https://scripts.clarity.ms/0.8.81-beta/clarity.js";
const sentinel = "gp-clarity-synthetic";
const search = origin + "/buscar";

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

let stop: () => Promise<void>;
test.beforeAll(async () => {
  stop = await startLoopbackOrigin();
});
test.afterAll(async () => {
  await stop?.();
});
test.afterEach(async ({}, info) => {
  await info.attach("sdk-sha256", {
    body: [tag, sdk].map((bytes) => createHash("sha256").update(bytes).digest("hex")).join("\n"),
    contentType: "text/plain",
  });
});

async function inspect(context: BrowserContext) {
  const collector: { phase: string; markers: string[]; events: number[] }[] = [];
  const requests: string[] = [];
  const ga4: string[] = [];
  let phase = "before";
  await context.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === origin) return route.continue();
    if (url.href === tagUrl || url.href === sdkUrl) {
      requests.push(url.pathname);
      return route.fulfill({
        contentType: "application/javascript",
        body: url.href === tagUrl ? tag : sdk,
      });
    }
    if (url.origin === "https://www.googletagmanager.com" && url.pathname === "/gtag/js") {
      ga4.push(url.searchParams.get("id") ?? "");
      return route.fulfill({
        contentType: "application/javascript",
        body: "/* GA4 is not under test. */",
      });
    }
    if (url.hostname.endsWith(".clarity.ms")) {
      requests.push(url.pathname);
      if (url.pathname === "/collect") {
        const body = req.postDataBuffer() ?? Buffer.alloc(0);
        const headers = await req.allHeaders();
        const text = (
          body[0] === 31 && body[1] === 139
            ? gunzipSync(body)
            : headers["content-encoding"] === "deflate"
              ? inflateSync(body)
              : body
        ).toString();
        const payload = JSON.parse(text);
        const raw = [req.url(), JSON.stringify(headers), text].join("\n");
        collector.push({
          phase,
          markers: [...new Set(raw.match(/gp-clarity-synthetic-[a-z]+/g) ?? [])],
          events: payload.a?.map((row: unknown[]) => row[1]) ?? [],
        });
      }
      return route.fulfill({ status: 204 });
    }
    return route.abort();
  });
  return {
    collector,
    requests,
    ga4,
    phase: (value: string) => {
      phase = value;
    },
  };
}

async function startOfficialScript(page: Page) {
  await page.evaluate((url) => {
    // Test-only setup. Even explicit DOM masking is insufficient for envelope URLs.
    document.documentElement.setAttribute("data-clarity-mask", "true");
    const layer: unknown[][] = [];
    const queue = Object.assign((...args: unknown[]) => layer.push(args), { q: layer });
    const browser = window as typeof window & { clarity: typeof queue };
    browser.clarity = queue;
    queue("consentv2", { ad_Storage: "denied", analytics_Storage: "granted" });
    const script = document.createElement("script");
    script.async = true;
    script.referrerPolicy = "no-referrer";
    script.src = url;
    document.head.append(script);
  }, tagUrl);
}

test("the hosted tag can send a masked page's URL parameters and referrer", async ({
  context,
  page,
}, info) => {
  const wire = await inspect(context);
  await page.goto(search + "?q=" + sentinel + "-query", {
    referer: origin + "/buscar?q=" + sentinel + "-referrer",
  });
  const accept = page.getByRole("button", { name: "Aceptar cookies analíticas" });
  await expect(accept).toBeVisible();
  expect(wire.requests).toEqual([]);
  await accept.click();
  await expect.poll(() => wire.ga4).toEqual(["G-QE4QC03W0Z"]);
  expect(wire.requests).toEqual([]);
  await page.evaluate((text) => {
    const sample = document.createElement("span");
    sample.textContent = text;
    document.body.append(sample);
  }, sentinel + "-dom");
  wire.phase("consented");
  await startOfficialScript(page);
  await expect.poll(() => wire.collector.length, { timeout: 15_000 }).toBeGreaterThan(0);
  const sent = wire.collector.flatMap((payload) => payload.markers);
  // Positive findings of a diagnostic test. These are release blockers.
  expect(sent).toContain(sentinel + "-query");
  expect(sent).toContain(sentinel + "-referrer");
  expect(sent).not.toContain(sentinel + "-dom");
  expect(wire.requests).toContain("/c.gif");
  await info.attach("hosted-privacy-findings", {
    body: JSON.stringify(wire.collector),
    contentType: "application/json",
  });
});

test("a clean initial URL does not protect later SPA queries and ConsentV2 denied can still send", async ({
  context,
  page,
}, info) => {
  const wire = await inspect(context);
  await page.goto(search);
  wire.phase("initial");
  await startOfficialScript(page);
  await expect.poll(() => wire.collector.length, { timeout: 15_000 }).toBeGreaterThan(0);
  expect(wire.collector.flatMap((item) => item.markers)).toEqual([]);
  wire.phase("spa");
  await page.evaluate(
    (token) => history.replaceState(history.state, "", "/buscar?q=" + token),
    sentinel + "-spa"
  );
  await page.getByTestId("whatsapp-button").evaluate((el) => {
    el.addEventListener("click", (event) => event.preventDefault(), { once: true, capture: true });
  });
  await page.getByTestId("whatsapp-button").click();
  await expect
    .poll(() => wire.collector.flatMap((hit) => hit.markers), { timeout: 15_000 })
    .toContain(sentinel + "-spa");
  wire.phase("denied");
  await page.evaluate(() => {
    const browser = window as typeof window & { clarity: (...args: unknown[]) => void };
    browser.clarity("consentv2", { ad_Storage: "denied", analytics_Storage: "denied" });
  });
  await page.getByRole("button", { name: "Preferencias de cookies" }).click();
  await expect
    .poll(() => wire.collector.filter((hit) => hit.phase === "denied").length, { timeout: 15_000 })
    .toBeGreaterThan(0);
  await info.attach("hosted-privacy-findings", {
    body: JSON.stringify(wire.collector),
    contentType: "application/json",
  });
});
