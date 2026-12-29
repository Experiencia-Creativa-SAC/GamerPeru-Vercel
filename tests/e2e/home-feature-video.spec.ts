import { expect, test } from "@playwright/test";

const featureEmbed = "https://www.youtube-nocookie.com/embed/3nAqLAV8JN0?**";

// Install the receiver after the frame response arrives, as the real player does. The
// frame publishes playback state in its DOM so the test verifies more than the button label.
const player = `<!doctype html><div role="status">playing</div><script>
  const status = document.querySelector('[role="status"]');
  addEventListener('message', ({ data, source, origin }) => {
    if (source !== parent) return;
    const message = JSON.parse(data);
    if (message.event === 'listening') {
      parent.postMessage(JSON.stringify({ event: 'onReady', id: message.id }), origin);
    }
    if (message.func === 'pauseVideo') status.textContent = 'paused';
    if (message.func === 'playVideo') status.textContent = 'playing';
  });
</script>`;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (window.top !== window) return;
    localStorage.setItem("gp-analytics-consent-v1", "denied");
    localStorage.setItem("gp-clarity-consent-v1", "denied");
  });
  await page.route("https://www.youtube-nocookie.com/embed/2gX-vyQwHsA?**", (route) =>
    route.abort("blockedbyclient")
  );
  await page.route("https://player.twitch.tv/**", (route) => route.abort("blockedbyclient"));
});

test("reproduces the latest playback choice after the home film loads late", async ({ page }) => {
  let releaseFrame!: () => void;
  const waitForChoice = new Promise<void>((resolve) => {
    releaseFrame = resolve;
  });
  await page.route(featureEmbed, async (route) => {
    await waitForChoice;
    await route.fulfill({ contentType: "text/html", body: player });
  });

  try {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const toggle = page.getByTestId("feature-video-toggle");
    await expect(toggle).toHaveAccessibleName("Pausar el video");
    for (const label of ["Reproducir el video", "Pausar el video", "Reproducir el video"]) {
      await toggle.click();
      await expect(toggle).toHaveAccessibleName(label);
    }
    releaseFrame();

    const state = page.frameLocator('[data-testid="feature-video-frame"]').getByRole("status");
    await expect(state).toHaveText("paused");
    await toggle.click();
    await expect(state).toHaveText("playing");
  } finally {
    releaseFrame();
  }
});

test("the home curtain and catalog stay usable when both videos are blocked", async ({ page }) => {
  await page.route(featureEmbed, (route) => route.abort("blockedbyclient"));
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const hint = page.getByTestId("video-hero-scroll-hint");
  await hint.focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  await expect(page.locator("#tienda")).toBeVisible();
  await expect(page.getByTestId("feature-video-toggle")).toBeEnabled();
  await expect(
    page.getByTestId("feature-video").getByRole("link", { name: "Ver más" })
  ).toHaveAttribute("href", "/productos/atk-a9-pro-max-white");
});
