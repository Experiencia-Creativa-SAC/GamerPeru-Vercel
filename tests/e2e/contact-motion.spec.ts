import { expect, test } from "@playwright/test";

const contactPages = ["/soporte/contacto", "/soporte", "/soporte/tienda-oficial"];

for (const width of [390, 1440]) {
  for (const reducedMotion of ["reduce", "no-preference"] as const) {
    test(`Hablemos stays usable at ${width}px with ${reducedMotion} motion`, async ({
      page,
      baseURL,
    }) => {
      if (!baseURL) throw new Error("A local storefront URL is required");
      const origin = new URL(baseURL).origin;
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion });
      await page.addInitScript(() => {
        localStorage.setItem("gp-analytics-consent-v1", "denied");
        localStorage.setItem("gp-clarity-consent-v1", "denied");
      });

      for (const path of contactPages) {
        const scripts = Promise.withResolvers<void>();
        await page.route("**/*", async (route) => {
          const request = route.request();
          const url = new URL(request.url());
          if (url.origin !== origin) return route.abort();
          if (request.resourceType() === "script" && url.pathname.startsWith("/_next/static/")) {
            await scripts.promise;
          }
          await route.continue();
        });

        try {
          await page.goto(path, { waitUntil: "commit" });
          const heading = page.getByRole("heading", { name: "Hablemos", exact: true });
          const details = heading.locator("xpath=../..");
          const reveal = details.locator("..");
          // Playwright's visibility check alone considers opacity: 0 visible.
          await expect(reveal).toHaveCSS("opacity", reducedMotion === "reduce" ? "1" : "0");
          await expect(reveal).toHaveCSS(
            "transform",
            reducedMotion === "reduce" ? "none" : "matrix(1, 0, 0, 1, 0, 28)"
          );

          scripts.resolve();
          await page.waitForLoadState("domcontentloaded");
          await heading.scrollIntoViewIfNeeded();
          await expect(reveal).toHaveCSS("opacity", "1");
          await expect(reveal).toHaveCSS("transform", "none");
          await expect(details.getByText(/Usa el WhatsApp comercial/)).toBeVisible();
          await expect(details.locator('a[href^="https://wa.me/"]')).toBeVisible();
          await expect(
            details.getByRole("link", { name: "Grupo comunitario de WhatsApp de Gamer Perú" })
          ).toBeVisible();
        } finally {
          scripts.resolve();
          await page.unrouteAll({ behavior: "ignoreErrors" });
        }
      }
    });
  }
}
