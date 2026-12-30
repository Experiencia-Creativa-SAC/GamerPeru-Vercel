import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const toolPath = "/herramientas/recomendador-de-mouses";
const order = [
  "Productos",
  "Mouses",
  "Teclados",
  "IEM",
  "Mousepads",
  "Herramientas",
  "Blog",
  "Soporte",
  "Software",
];
const description =
  "Encuentra tu mouse ideal según tus preferencias, tipo de agarre y presupuesto.";

async function openHome(page: Page) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const configure = page.getByRole("button", { name: "Configurar cookies" });
  if (await configure.isVisible()) {
    await configure.click();
    await page.getByRole("button", { name: "Rechazar opcionales" }).click();
  }
}

test("el menú editorial conserva el orden, el foco y la geometría en todos los anchos", async ({
  page,
  isMobile,
}, info) => {
  await openHome(page);
  for (const width of isMobile ? [360, 390, 430, 768] : [1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 1000 });
    const nav = page.getByRole("navigation", {
      name: isMobile ? "Categorías principales" : "Navegación principal",
    });
    const opener = page.getByRole("button", { name: "Abrir menú de navegación" });
    if (isMobile) await opener.tap();
    const triggers = isMobile
      ? nav.locator(":scope > div > :is(button,a)")
      : nav.locator(":scope > ul > li > :is(button,a)");
    await expect(triggers).toHaveText(order);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width
    );
    if (!isMobile) {
      const bounds = await nav.evaluate((element) => {
        const wrapper = element.parentElement!;
        const before = wrapper.previousElementSibling!.getBoundingClientRect();
        const after = wrapper.nextElementSibling!.getBoundingClientRect();
        const links = element.firstElementChild!.getBoundingClientRect();
        return [links.left - before.right, after.left - links.right];
      });
      expect(Math.min(...bounds)).toBeGreaterThanOrEqual(-1);
    }
    const tools = nav.getByRole("button", { name: "Herramientas", exact: true });
    const panel = nav.locator(isMobile ? "#drawer-cat-herramientas" : "#mega-menu-herramientas");
    if (isMobile) await tools.tap();
    else {
      await tools.focus();
      await tools.press("Enter");
    }
    await expect(tools).toHaveAttribute("aria-expanded", "true");
    await expect(panel.getByText(description)).toBeVisible();
    const link = panel.getByRole("link", { name: "Recomendador de mouses", exact: true });
    await expect(link).toHaveAttribute("href", toolPath);
    if (!isMobile) {
      await page.keyboard.press("Tab");
      await expect(link).toBeFocused();
    }
    if (width === 1440 || width === 390) {
      const scope = isMobile
        ? 'dialog[aria-label="Menú de navegación móvil"]'
        : 'nav[aria-label="Navegación principal"]';
      expect((await new AxeBuilder({ page }).include(scope).analyze()).violations).toEqual([]);
      if (isMobile) {
        await page
          .getByRole("dialog", { name: "Menú de navegación móvil" })
          .locator('[role="document"]')
          .screenshot({ path: info.outputPath("menu-herramientas.png"), animations: "disabled" });
      } else {
        await page.screenshot({
          path: info.outputPath("menu-herramientas.png"),
          clip: { x: 0, y: 0, width, height: 260 },
          animations: "disabled",
        });
      }
    }
    if (isMobile) await tools.tap();
    else await page.keyboard.press("Escape");
    await expect(tools).toHaveAttribute("aria-expanded", "false");
    await expect(tools).toBeFocused();
    if (!isMobile) {
      await tools.click();
      await expect(tools).toHaveAttribute("aria-expanded", "true");
      await tools.click();
      await expect(tools).toHaveAttribute("aria-expanded", "false");
    }
    const mouses = nav.getByRole("button", { name: "Mouses", exact: true });
    await mouses.click();
    const mousePanel = nav.locator(isMobile ? "#drawer-cat-mouses" : "#mega-menu-mouses");
    await expect(
      mousePanel.getByRole("link", { name: "Recomendador de mouses", exact: true })
    ).toHaveAttribute("href", toolPath);
    await page.keyboard.press("Escape");
    if (isMobile) await expect(opener).toBeFocused();
    else await expect(mouses).toBeFocused();
  }
});

test("el blog y el recomendador son accesibles desde los enlaces editoriales", async ({
  page,
  request,
  isMobile,
}, info) => {
  const home = await request.get("/");
  const html = await home.text();
  expect(html).toContain('href="/blog"');
  expect(html).toContain('href="' + toolPath + '"');
  expect(html).toContain('id="home-recommender"');

  await openHome(page);
  const promo = page.getByRole("region", { name: "Recomendador de mouses" });
  await expect(promo.getByRole("link", { name: "Usar el recomendador" })).toHaveAttribute(
    "href",
    toolPath
  );
  await promo.scrollIntoViewIfNeeded();
  for (const image of await promo.locator("img").all()) {
    await expect(image).toHaveAttribute("src", /^\/recomendador\/agarres\/.*\.webp$/);
    await image.evaluate(async (node) => (node as HTMLImageElement).decode());
  }
  await promo.screenshot({
    path: info.outputPath("bloque-recomendador.png"),
    animations: "disabled",
  });
  const footer = page.getByRole("contentinfo");
  await expect(footer.getByRole("link", { name: "Herramientas", exact: true })).toHaveAttribute(
    "href",
    toolPath
  );
  await expect(footer.getByRole("link", { name: "Blog", exact: true })).toHaveAttribute(
    "href",
    "/blog"
  );

  if (isMobile) await page.getByRole("button", { name: "Abrir menú de navegación" }).tap();
  const nav = page.getByRole("navigation", {
    name: isMobile ? "Categorías principales" : "Navegación principal",
  });
  await nav.getByRole("link", { name: "Blog", exact: true }).click();
  await expect(page).toHaveURL(/\/blog$/);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  expect(await (await request.get("/sitemap.xml")).text()).not.toContain(
    "<loc>https://gamerperu.com/blog"
  );

  await page.goto("/categorias/mouses");
  const main = page.getByRole("main");
  await main.getByRole("link", { name: "Recomendador de mouses", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(toolPath + "$"));
  const wizard = page.getByTestId("mouse-recommender");
  for (let step = 0; step < 3; step++)
    await wizard.getByRole("button", { name: "Continuar" }).click();
  await wizard.getByRole("button", { name: "Ver resultados" }).click();
  await expect(wizard.getByRole("heading", { name: "Tus resultados" })).toBeVisible();
  await expect(wizard.getByRole("link", { name: /^Ver producto / }).first()).toBeVisible();

  for (const path of ["/productos", "/carrito", "/checkout"]) {
    expect((await request.get(path)).status()).toBe(200);
  }
});
