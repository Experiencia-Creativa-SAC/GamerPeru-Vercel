import { devices, expect, test, type Page } from "@playwright/test";

const heroEmbed = "https://www.youtube-nocookie.com/embed/2gX-vyQwHsA?**";
const approvedPoster = /mchose-k7-v2-hero-poster[^/]*\.webp$/;
const player = `<!doctype html><body style="background:#202830"><script>
  let parentOrigin, id;
  const notify = (event, info) => parent.postMessage(JSON.stringify({ event, id, info }), parentOrigin);
  addEventListener('message', ({ source, origin, data }) => {
    if (source !== parent || id) return;
    const message = JSON.parse(data);
    if (message.event !== 'listening') return;
    id = message.id;
    parentOrigin = origin;
    notify('onReady');
    notify('initialDelivery', { playerState: 1, currentTime: 0 });
    document.body.dataset.ready = 'true';
  });
  document.body.addEventListener('test-first-picture', () =>
    notify('infoDelivery', { playerState: 1, currentTime: 0.15 }));
  document.body.addEventListener('test-playback-error', () => notify('onError', 150));
</script></body>`;

async function openHome(page: Page) {
  const response = await page.goto("/", { waitUntil: "domcontentloaded" });
  expect(response?.ok()).toBe(true);
  const poster = page.getByTestId("video-hero-poster");
  const frame = page.getByTestId("video-hero-frame");
  await expect(poster).toHaveAttribute("src", approvedPoster);
  await expect
    .poll(() => poster.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBe(1280);
  await expect(frame).toHaveCSS("opacity", "0");
  await page.evaluate(() => document.fonts.ready);
  const posterBox = await poster.boundingBox();
  expect(posterBox).not.toBeNull();
  expect(await frame.boundingBox()).toEqual(posterBox);
  return { poster, frame, posterBox };
}

for (const [name, device] of [
  ["desktop", { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } }],
  ["mobile", { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } }],
] as const) {
  test.describe(`hero poster · ${name}`, () => {
    test.use({
      viewport: device.viewport,
      deviceScaleFactor: device.deviceScaleFactor,
      hasTouch: device.hasTouch,
      isMobile: device.isMobile,
      userAgent: device.userAgent,
    });

    test.beforeEach(async ({ page }) => {
      await page.addInitScript(() => {
        if (window.top !== window) return;
        localStorage.setItem("gp-analytics-consent-v1", "denied");
        localStorage.setItem("gp-clarity-consent-v1", "denied");
      });
      await page.route("https://player.twitch.tv/**", (route) => route.abort("blockedbyclient"));
      await page.route("https://www.youtube-nocookie.com/embed/3nAqLAV8JN0?**", (route) =>
        route.abort("blockedbyclient")
      );
    });

    test("keeps the WebP on a slow connection, reveals playback without shift and restores it on error", async ({
      page,
    }) => {
      let releaseFrame!: () => void;
      const delayedFrame = new Promise<void>((resolve) => {
        releaseFrame = resolve;
      });
      await page.route(heroEmbed, async (route) => {
        await delayedFrame;
        await new Promise<void>((resolve) => setTimeout(resolve, 2500));
        await route.fulfill({ contentType: "text/html", body: player });
      });

      try {
        const { poster, frame, posterBox } = await openHome(page);
        await page.evaluate(() => {
          const frame = document.querySelector('[data-testid="video-hero-frame"]')!;
          const observer = new PerformanceObserver((list) => {
            const shifted = list.getEntries().some((entry) => {
              const shift = entry as PerformanceEntry & { hadRecentInput: boolean; value: number };
              return !shift.hadRecentInput && shift.value > 0;
            });
            if (shifted) frame.setAttribute("data-test-layout-shift", "");
          });
          observer.observe({ type: "layout-shift" });
        });
        releaseFrame();

        const receiver = frame.contentFrame().locator("body");
        await expect(receiver).toHaveAttribute("data-ready", "true");
        await expect(frame).toHaveCSS("opacity", "0");
        await receiver.dispatchEvent("test-first-picture");
        await expect(frame).toHaveCSS("opacity", "1");
        expect(await frame.boundingBox()).toEqual(posterBox);

        await receiver.dispatchEvent("test-playback-error");
        await expect(frame).toHaveCSS("opacity", "0");
        expect(await poster.boundingBox()).toEqual(posterBox);
        await expect(frame).not.toHaveAttribute("data-test-layout-shift", "");
      } finally {
        releaseFrame();
      }
    });

    test("serves the approved WebP and keeps the curtain usable when the player is blocked", async ({
      page,
      request,
    }, info) => {
      await page.route(heroEmbed, (route) => route.abort("blockedbyclient"));
      const { poster, frame } = await openHome(page);
      const image = await request.get((await poster.getAttribute("src"))!);
      expect(image.ok()).toBe(true);
      expect(image.headers()["content-type"]).toContain("image/webp");
      await expect(frame).toHaveCSS("opacity", "0");
      await page.getByTestId("video-hero").screenshot({
        path: info.outputPath("respaldo-hero.png"),
        animations: "disabled",
      });

      await page.getByTestId("video-hero-scroll-hint").click();
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
      await expect(page.locator("#tienda")).toBeInViewport();
    });
  });
}
