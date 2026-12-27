import { expect, test } from "@playwright/test";

const POLICY_PATH = "/legal/devoluciones";
const CANONICAL = "https://gamerperu.com" + POLICY_PATH;
const TITLE = "Política de Cambios y Devoluciones";

test.use({ javaScriptEnabled: false });

for (const width of [375, 1440]) {
  test(`publishes the returns policy in the initial HTML at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    expect((await page.goto(POLICY_PATH))?.status()).toBe(200);
    await expect(page).toHaveTitle(`${TITLE} | Gamer Perú`);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", CANONICAL);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      "content",
      /solicitar un cambio o una devolución/
    );

    const heading = page.getByRole("heading", { level: 1, name: TITLE });
    await expect(heading).toBeVisible();
    await expect(heading).toHaveCSS("opacity", "1");
    const policy = page.locator("main article");
    await expect(policy).toHaveCSS("opacity", "1");
    await expect(policy.getByRole("heading", { level: 2 })).toHaveCount(6);
    await expect(policy.locator("#cuando-comunicar")).toContainText(
      /7 días calendario.*recomendación y no limita ni extingue/
    );
    await expect(
      policy.getByRole("link", { name: "Canales oficiales de atención" })
    ).toHaveAttribute("href", "/soporte/contacto");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    ).toBeLessThanOrEqual(1);
  });
}

test("links the returns policy from the footer, terms and sitemap", async ({ page, request }) => {
  expect((await page.goto("/legal/terminos"))?.status()).toBe(200);
  await expect(
    page.locator("footer").getByRole("link", { name: "Cambios y devoluciones" })
  ).toHaveAttribute("href", POLICY_PATH);
  await expect(page.locator("main article").getByRole("link", { name: TITLE })).toHaveAttribute(
    "href",
    POLICY_PATH
  );
  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.status()).toBe(200);
  expect(await sitemap.text()).toContain(`<loc>${CANONICAL}</loc>`);
});
