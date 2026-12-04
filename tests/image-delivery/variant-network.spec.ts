import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

const origin = "http://127.0.0.1:3091";
const original = (id: string) => `${origin}/products/mouse-pro-mod-${id}/variant-black.png`;
const derivative = (width: string) =>
  `${origin}/responsive/v1/${width}/products/mouse-pro-mod-01/variant-black.png.webp`;

async function observe(page: Page) {
  const prohibited: string[] = [];
  const paths: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() === "image") paths.push(request.url());
  });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (
      /\/(?:cdn-cgi\/(?:image|media)|_next\/image|images\/v[12])(?:\/|$)/i.test(url.pathname) ||
      /(?:^|\.)(?:imagedelivery\.net|cloudflareimages\.com)$/i.test(url.hostname)
    ) {
      prohibited.push(url.href);
      return route.abort();
    }
    return route.continue();
  });
  return { paths, prohibited };
}

test("mobile and desktop select measured R2 variants without hitting the app image routes", async ({
  page,
  request,
}) => {
  const { paths, prohibited } = await observe(page);
  await page.setViewportSize({ width: 320, height: 720 });
  const small = page.waitForResponse((response) => response.url() === derivative("320"));
  const firstNavigation = await page.goto("/productos/mouse-pro-mod-01");
  expect(firstNavigation?.status()).toBe(200);
  const img = page.getByTestId("gallery-main-stage").locator("img").first();
  await expect
    .poll(() => img.evaluate((element: HTMLImageElement) => element.currentSrc))
    .toBe(derivative("320"));
  const smallResponse = await small;
  expect(smallResponse.status()).toBe(200);
  expect(smallResponse.headers()["content-type"]).toBe("image/webp");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(img).toHaveAttribute(
    "srcset",
    [`${derivative("320")} 320w`, `${derivative("768")} 768w`, `${derivative("full")} 1200w`].join(
      ", "
    )
  );
  await expect
    .poll(() => img.evaluate((element: HTMLImageElement) => element.currentSrc))
    .toBe(derivative("768"));
  await expect
    .poll(() =>
      img.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)
    )
    .toBe(true);
  expect(prohibited).toEqual([]);
  expect(paths.some((url) => url.includes("/fotos/"))).toBe(false);
  const [direct, legacy, full] = await Promise.all([
    request.get(derivative("768")),
    request.get("/fotos/768/products/mouse-pro-mod-01/variant-black.png"),
    request.get(original("01")),
  ]);
  expect(direct.status()).toBe(200);
  expect(legacy.status()).toBe(200);
  const p = await direct.body();
  expect(await legacy.body()).toEqual(p);
  expect(p.length).toBeLessThan((await full.body()).length);
  await test.info().attach("image-transfer.json", {
    contentType: "application/json",
    body: JSON.stringify({
      originalBytes: (await full.body()).length,
      narrowVariant: { url: smallResponse.url(), status: smallResponse.status() },
      wideVariant: { url: direct.url(), status: direct.status() },
      variantBytes: p.length,
      appImageRequests: paths.filter((url) => url.includes("/fotos/")).length,
    }),
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  await expect
    .poll(() => img.evaluate((element: HTMLImageElement) => element.currentSrc))
    .toMatch(/^http:\/\/127\.0\.0\.1:3091\/responsive\//);
});

test("a missing variant falls back to the original and an unindexed image needs no variant request", async ({
  page,
}) => {
  const { prohibited, paths } = await observe(page);
  await page.goto("/productos/mouse-pro-mod-02");
  const img = page.getByTestId("gallery-main-stage").locator("img").first();
  await expect
    .poll(() => img.evaluate((el: HTMLImageElement) => el.currentSrc))
    .toBe(original("02"));
  await expect
    .poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  expect(
    paths.some((url) => url.includes("/responsive/") && url.includes("mouse-pro-mod-02"))
  ).toBe(true);
  await page.goto("/productos/mouse-pro-mod-03");
  await expect
    .poll(() => img.evaluate((el: HTMLImageElement) => el.currentSrc))
    .toBe(original("03"));
  expect(
    paths.some((url) => url.includes("/responsive/") && url.includes("mouse-pro-mod-03"))
  ).toBe(false);
  expect(prohibited).toEqual([]);
});
