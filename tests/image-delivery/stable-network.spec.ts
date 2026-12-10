import { createServer, type Server } from "node:http";
import { expect, test } from "@playwright/test";
import sharp from "sharp";

const cdn = "http://127.0.0.1:3091";
const photo = "products/mouse-pro-mod-01/variant-black.png";
const missing = "products/mouse-pro-mod-02/variant-black.png";
const prohibited = /\/cdn-cgi\/(?:image|media)\b|imagedelivery\.net|cloudflareimages\.com/i;
let server: Server;
const cdnRequests: string[] = [];

test.beforeAll(async () => {
  const image = (width: number) =>
    sharp({ create: { width, height: 80, channels: 3, background: "#123456" } });
  const variants = new Map<string, Buffer>(
    await Promise.all(
      [320, 768].map(
        async (width) =>
          [`/responsive/v1/${width}/${photo}.webp`, await image(width).webp().toBuffer()] as const
      )
    )
  );
  const original = await image(1200).png().toBuffer();
  server = createServer((request, response) => {
    const path = request.url ?? "";
    cdnRequests.push(path);
    const variant = variants.get(path);
    if (variant) {
      response.writeHead(200, { "Content-Type": "image/webp" }).end(variant);
    } else if (path === `/responsive/v1/768/${missing}.webp`) {
      response.writeHead(204).end();
    } else if (path === `/${photo}` || path === `/${missing}`) {
      response.writeHead(200, { "Content-Type": "image/png" }).end(original);
    } else {
      response.writeHead(404, { "Content-Length": "0" }).end();
    }
  });
  await new Promise<void>((resolve, reject) =>
    server.once("error", reject).listen(3091, "127.0.0.1", resolve)
  );
});

test.afterAll(async () => {
  await new Promise<void>(
    (resolve, reject) => server?.close((error) => (error ? reject(error) : resolve())) ?? resolve()
  );
});

test("la base estable sirve WebP preparados y conserva el original cuando falta una variante", async ({
  request,
}) => {
  for (const width of [320, 768]) {
    const response = await request.get(`/fotos/${width}/${photo}`, { maxRedirects: 0 });
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe("image/webp");
    expect((await sharp(await response.body()).metadata()).width).toBe(width);
  }
  const fallback = await request.get(`/fotos/768/${missing}`, { maxRedirects: 0 });
  expect(fallback.status()).toBe(307);
  expect(fallback.headers().location).toBe(`${cdn}/${missing}`);
  expect((await request.get(fallback.headers().location!)).ok()).toBe(true);
  const count = cdnRequests.length;
  expect((await request.get("/fotos/320/payment-proofs/private.webp")).status()).toBe(404);
  expect((await request.get(`/fotos/999/${photo}`)).status()).toBe(404);
  expect(cdnRequests).toHaveLength(count);
});

test("la ficha pública no solicita transformaciones facturables", async ({ page }) => {
  const transformations: string[] = [];
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (prohibited.test(url)) transformations.push(url);
    return new URL(url).hostname === "127.0.0.1" ? route.continue() : route.abort();
  });
  for (const width of [390, 1366]) {
    await page.setViewportSize({ width, height: 850 });
    const response = await page.goto("/productos/mouse-pro-mod-01", {
      waitUntil: "domcontentloaded",
    });
    expect(response?.status()).toBe(200);
    await expect(page.getByTestId("gallery-main-stage")).toBeVisible();
  }
  expect(transformations).toEqual([]);
  expect(cdnRequests.filter((path) => prohibited.test(path))).toEqual([]);
});
