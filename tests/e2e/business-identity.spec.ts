import { expect, test } from "@playwright/test";

const identity =
  "Gamer Perú es una marca comercial de Experiencia Creativa S.A.C. (RUC 20602218725).";
const contactPath = "/soporte/contacto";

test.use({ javaScriptEnabled: false });

for (const width of [390, 1440]) {
  test(`business identity and contact are present in the initial HTML at ${width}px`, async ({
    page,
    baseURL,
  }) => {
    if (!baseURL) throw new Error("A local storefront URL is required");
    const origin = new URL(baseURL).origin;
    await page.route("**/*", (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
    );
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const footer = page.getByRole("contentinfo", { name: "Pie de página" });
    await expect(footer.getByText("Experiencia Creativa S.A.C. · RUC 20602218725")).toBeVisible();
    const contact = footer.getByRole("link", { name: "Contacto", exact: true });
    await expect(contact).toHaveAttribute("href", contactPath);

    const scripts = await page.locator('script[type="application/ld+json"]').allTextContents();
    const stores = scripts
      .map((script) => JSON.parse(script))
      .filter((schema) => schema["@type"] === "OnlineStore");
    expect(stores).toHaveLength(1);
    const [store] = stores;
    expect(store).toMatchObject({
      "@id": "https://gamerperu.com/#organization",
      name: "Gamer Perú",
      legalName: "Experiencia Creativa S.A.C.",
      taxID: "20602218725",
      url: "https://gamerperu.com/",
      contactPoint: { url: "https://gamerperu.com/soporte/contacto", name: "WhatsApp comercial" },
    });
    expect(store).not.toHaveProperty("address");
    expect(store.contactPoint).not.toHaveProperty("email");
    expect(store.sameAs.every((url: string) => !url.includes("whatsapp.com"))).toBe(true);

    await contact.click();
    await expect(page).toHaveURL((url) => url.pathname === contactPath);
    await expect(page.getByRole("heading", { name: "Contacto", exact: true })).toBeVisible();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      `https://gamerperu.com${contactPath}`
    );
    await expect(page.getByRole("main").locator("form")).toHaveCount(1);

    for (const route of [contactPath, "/soporte", "/soporte/tienda-oficial"]) {
      if (route !== contactPath) await page.goto(route, { waitUntil: "domcontentloaded" });
      const main = page.getByRole("main");
      await expect(main.getByText(identity, { exact: true })).toHaveCount(1);
      await expect(main.getByText("WhatsApp comercial", { exact: true })).toHaveCount(1);
      await expect(
        main.getByRole("link", { name: "Grupo comunitario de WhatsApp de Gamer Perú" })
      ).toHaveAttribute("href", /^https:\/\/chat\.whatsapp\.com\//);
      await expect(main.locator('a[href^="https://wa.me/"]').first()).toHaveAttribute(
        "href",
        `https://wa.me/${store.contactPoint.telephone.slice(1)}`
      );
      await expect(main.getByText(/confirma por ese canal el punto y el horario/)).toHaveCount(1);
      await expect(main.getByText(/Aramburú|706A|xpcreativa\.com/i)).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width
      );
    }

    for (const route of ["/legal/terminos", "/legal/privacidad"]) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await expect(
        page
          .getByRole("main")
          .getByText(/Experiencia Creativa S\.A\.C\. \(RUC 20602218725\)/)
          .first()
      ).toBeVisible();
    }
  });
}
