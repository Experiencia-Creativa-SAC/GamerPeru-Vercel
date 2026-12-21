import { expect, test } from "@playwright/test";

test("offers standalone installation with Gamer Perú icons", async ({
  browserName,
  context,
  page,
}) => {
  const response = await page.goto("/");
  expect(response?.ok()).toBe(true);

  const manifestLink = page.locator('link[rel="manifest"]');
  await expect(manifestLink).toHaveAttribute("href", "/manifest.webmanifest");
  const manifestResponse = await page.request.get("/manifest.webmanifest");
  expect(manifestResponse.ok()).toBe(true);
  expect(manifestResponse.headers()["content-type"]).toContain("application/manifest+json");

  const manifest = await manifestResponse.json();
  expect(manifest).toMatchObject({
    id: "/",
    name: "Gamer Perú",
    lang: "es-PE",
    start_url: "/",
    scope: "/",
    display: "standalone",
  });

  const icons = [
    { src: "/icons/pwa-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/icon.png", sizes: "512x512", type: "image/png", purpose: "any" },
    {
      src: "/icons/pwa-maskable-512.png",
      sizes: "512x512",
      type: "image/png",
      purpose: "maskable",
    },
  ];
  expect(manifest.icons).toEqual(expect.arrayContaining(icons));
  await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute(
    "content",
    "yes"
  );
  const appleIcon = page.locator('link[rel="apple-touch-icon"]');
  await expect(appleIcon).toHaveAttribute("sizes", "180x180");
  const appleIconUrl = await appleIcon.getAttribute("href");
  expect(appleIconUrl).toBeTruthy();

  for (const { src, sizes } of [...icons, { src: appleIconUrl!, sizes: "180x180" }]) {
    const dimensions = await page.evaluate(async (url) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      return image.naturalWidth + "x" + image.naturalHeight;
    }, src);
    expect(dimensions, src).toBe(sizes);
  }

  if (browserName === "chromium") {
    const session = await context.newCDPSession(page);
    try {
      const { installabilityErrors } = await session.send("Page.getInstallabilityErrors");
      expect(installabilityErrors).toEqual([]);
    } finally {
      await session.detach();
    }
  }
});
