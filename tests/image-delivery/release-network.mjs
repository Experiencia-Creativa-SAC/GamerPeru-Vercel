import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { chromium, request } from "@playwright/test";
import sharp from "sharp";
import {
  isPublicPhotoKey,
  PRODUCTION_MEDIA_ORIGIN,
  variantKey,
} from "../../src/lib/media/public-image-variants.ts";

const [store, expectedVersion, product, key, evidencePath] = process.argv.slice(2);
const origin = new URL(store).origin;
const cloudflare = origin === "https://gamerperu.com";
assert(
  cloudflare || /^http:\/\/127\.0\.0\.1:\d+$/.test(origin),
  "Use loopback Wrangler or gamerperu.com"
);
assert.match(expectedVersion, /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
assert.match(product, /^\/productos\/[a-z\d-]+$/);
assert(isPublicPhotoKey(key));
assert(evidencePath, "Provide a path for the network capture");

const headers = { "x-gamerperu-release-probe": "image-delivery" };
if (cloudflare)
  headers["cloudflare-workers-version-overrides"] = `gamerperu-vercel="${expectedVersion}"`;
const versionHeader = "x-gamerperu-worker-version";
const original = `${PRODUCTION_MEDIA_ORIGIN}/${key}`;
const capture = { origin, expectedVersion, images: [], legacy: [], prohibited: [] };
const browser = await chromium.launch();
const wire = await request.newContext({
  baseURL: origin,
  extraHTTPHeaders: headers,
  maxRedirects: 0,
});
try {
  for (const width of [320, 768]) {
    const viewport = { width: width === 320 ? 320 : 390, height: 844 };
    const context = await browser.newContext({ viewport, serviceWorkers: "block" });
    try {
      const page = await context.newPage();
      const variant = `${PRODUCTION_MEDIA_ORIGIN}/${variantKey(key, width)}`;
      await page.route("**/*", (route) => {
        const url = new URL(route.request().url());
        if (
          /^\/(?:cdn-cgi\/(?:image|media)|images\/v[12]|_next\/image|fotos)(?:\/|$)/i.test(
            url.pathname
          ) ||
          /(?:^|\.)(?:imagedelivery\.net|cloudflareimages\.com)$/i.test(url.hostname)
        ) {
          capture.prohibited.push(`${url.origin}${url.pathname}`);
          return route.abort();
        }
        if (url.origin === origin)
          return route.continue({ headers: { ...route.request().headers(), ...headers } });
        return route.continue();
      });
      const imageResponse = page.waitForResponse(variant, { timeout: 15000 }).catch(() => null);
      const doc = await page.goto(origin + product, { waitUntil: "domcontentloaded" });
      assert.equal(doc.status(), 200);
      assert.equal(
        doc.headers()[versionHeader],
        expectedVersion,
        "Document came from a different Worker version"
      );
      const image = await imageResponse;
      assert(image, `El navegador no solicitó ${variant}`);
      assert.equal(image.status(), 200);
      assert.equal(image.headers()["content-type"], "image/webp");
      const metadata = await sharp(await image.body()).metadata();
      assert.equal(metadata.width, width);
      const gallery = page.getByTestId("gallery-main-stage").locator("img").first();
      await gallery.evaluate((element) => element.decode());
      const { src, srcset } = await gallery.evaluate((element) => ({
        src: element.currentSrc,
        srcset: element.srcset,
      }));
      assert.equal(src, variant);
      assert(srcset.includes(variant + ` ${width}w`));
      capture.images.push({
        viewport,
        url: image.url(),
        status: image.status(),
        bytesWidth: metadata.width,
        contentType: image.headers()["content-type"],
        cache: image.headers()["cf-cache-status"],
        documentVersion: doc.headers()[versionHeader],
        documentRay: doc.headers()["cf-ray"],
        srcset,
      });
    } finally {
      await context.close();
    }
  }
  assert.deepEqual(capture.prohibited, []);

  for (const [label, path, status] of [
    ["CDN actual", legacyPath(original), 200],
    [
      "Dominio anterior",
      legacyPath(original.replace("cdn.gamerperu.com", "media.gamerperu.com")),
      200,
    ],
    ["Ruta /fotos", `/fotos/320/${key}`, 200],
    ["Comprobante privado", legacyPath(`${PRODUCTION_MEDIA_ORIGIN}/payment-proofs/test.webp`), 400],
    ["Origen externo", legacyPath("https://example.com/test.webp"), 400],
  ]) {
    const response = await wire.get(path);
    assert.equal(
      response.headers()[versionHeader],
      expectedVersion,
      `${label}: respuesta de otra versión`
    );
    assert.equal(response.status(), status, label);
    let bytesWidth;
    if (status === 200) {
      assert.equal(response.headers()["content-type"], "image/webp");
      bytesWidth = (await sharp(await response.body()).metadata()).width;
      if (label === "Ruta /fotos") assert.equal(bytesWidth, 320);
    }
    capture.legacy.push({
      label,
      path,
      status: response.status(),
      contentType: response.headers()["content-type"],
      version: response.headers()[versionHeader],
      ray: response.headers()["cf-ray"],
      bytesWidth,
    });
  }
  const localPath = "/media/mega-menu/angulo-1.webp";
  const local = await wire.get(legacyPath(localPath));
  assert.equal(local.headers()[versionHeader], expectedVersion);
  assert.equal(local.status(), 307);
  assert.equal(local.headers().location, localPath);
  const asset = await wire.get(localPath);
  assert.equal(asset.status(), 200);
  assert.equal(asset.headers()["content-type"], "image/webp");
  capture.legacy.push({
    label: "Archivo local",
    status: local.status(),
    location: localPath,
    targetStatus: asset.status(),
    version: local.headers()[versionHeader],
  });
  await writeFile(evidencePath, JSON.stringify(capture, null, 2) + "\n");
  console.log(`Image release verified: ${expectedVersion}`);
} finally {
  await Promise.all([wire.dispose(), browser.close()]);
}

function legacyPath(source) {
  return "/_next/image?" + new URLSearchParams({ url: source, w: "320", q: "75" });
}
