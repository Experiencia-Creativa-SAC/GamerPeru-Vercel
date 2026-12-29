import { expect, test } from "@playwright/test";

const available = "Lo que tenemos disponible";
const atk = "ATK A9 Plus 2.0";
const stockSearch = "/buscar?q=StockQA&stock=1&marca=stock-qa&sort=precio-menor";

test("filtra el stock antes de paginar y conserva búsqueda, marca, precio y orden", async ({
  page,
}) => {
  await page.goto(stockSearch);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, follow");
  await expect(page.getByRole("heading").filter({ hasText: "StockQA Mouse 001" })).toBeVisible();
  await expect(page.getByRole("button", { name: "En stock", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  await expect(page.getByText(/25 resultados para/)).toBeVisible();
  const next = page.getByRole("link", { name: "Página siguiente", exact: true });
  await next.click();
  await expect(page).toHaveURL(/page=2/);
  expect(Object.fromEntries(new URL(page.url()).searchParams)).toMatchObject({
    stock: "1",
    marca: "stock-qa",
    sort: "precio-menor",
    q: "StockQA",
  });
  await expect(page.getByRole("heading", { name: "StockQA Mouse 013" })).toBeVisible();
  await next.click();
  await expect(page.getByRole("heading", { name: "StockQA Mouse 025" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "StockQA Mouse 026" })).toHaveCount(0);

  await page.goto(stockSearch + "&precio_max=100");
  await expect(
    page.getByRole("heading", { name: "No encontramos productos con estos filtros." })
  ).toBeVisible();
  await page.goto(stockSearch);
  await page.getByRole("button", { name: "En stock", exact: true }).click();
  await expect(page).not.toHaveURL(/stock=/);
  await expect(page.getByText(/210 resultados para/)).toBeVisible();

  for (const route of ["/productos", "/categorias/mouses", "/marcas/stock-qa"]) {
    await page.goto(route);
    const toggle = page.getByRole("button", { name: "En stock", exact: true });
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await toggle.click();
    await expect(page).toHaveURL(/stock=1/);
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
  }
});

test("la colección, la tarjeta, el HTML de la ficha y el feed indican la misma oferta", async ({
  page,
  request,
}, testInfo) => {
  await page.goto("/");
  const rail = page.getByRole("region", { name: available, exact: true });
  await expect(rail.getByTestId("product-card").first()).toBeVisible();
  await expect(rail.getByText("StockQA Mouse 210", { exact: true })).toHaveCount(0);
  await expect(
    rail.getByTestId("catalog-stock-label").getByText("Agotado", { exact: true })
  ).toHaveCount(0);

  await page.goto("/productos?marca=atk&stock=1&precio_min=150&precio_max=300&sort=precio-menor");
  await expect(
    page
      .getByRole("region", { name: "Herramientas de catálogo" })
      .getByText("2 productos", { exact: true })
  ).toBeVisible();
  const card = page
    .getByTestId("product-card")
    .filter({ has: page.getByRole("heading", { name: atk, exact: true }) });
  const link = card.getByRole("link", { name: atk, exact: true }).last();
  await expect(link).toHaveAttribute("href", "/productos/atk-a9-plus-2-0?color=negro");
  await expect(card.getByText("S/ 189.00", { exact: true })).toBeVisible();
  await expect(card.getByText("S/ 99.00", { exact: true })).toHaveCount(0);
  await expect(card.getByTestId("catalog-stock-label")).toContainText("en stock");
  await page.addStyleTag({
    content: "*, *::before, *::after { animation-duration: 0s !important; }",
  });
  await page.locator("main").screenshot({ path: testInfo.outputPath("catalogo-en-stock.png") });

  const product = await request.get((await link.getAttribute("href"))!);
  const html = await product.text();
  expect(html.includes("ATK-A9-PLUS-2-0-BLACK")).toBe(true);
  expect(html).toMatch(/"price":"?189(?:\.00)?"?[,}]/);
  expect(html).toContain("https://schema.org/InStock");
  await link.click();
  await expect(page.getByTestId("variant-sku")).toContainText("ATK-A9-PLUS-2-0-BLACK");

  const feed = await request.get("/feeds/google-merchant.xml");
  const xml = await feed.text();
  expect(feed.status()).toBe(200);
  const black = xml.match(
    /<item>(?:(?!<\/item>)[\s\S])*33000000-0000-4000-8500-000000000001(?:(?!<\/item>)[\s\S])*<\/item>/
  )?.[0];
  const blue = xml.match(
    /<item>(?:(?!<\/item>)[\s\S])*33000000-0000-4000-8500-000000000003(?:(?!<\/item>)[\s\S])*<\/item>/
  )?.[0];
  expect(black).toContain("<g:availability>in_stock</g:availability>");
  expect(black).toContain("<g:price>189.00 PEN</g:price>");
  expect(blue).toContain("<g:availability>out_of_stock</g:availability>");
  await page.goto("/productos?marca=atk&precio_max=100");
  await expect(card.getByTestId("catalog-stock-label")).toHaveText("Agotado a este precio");
  await expect(card.getByRole("link", { name: atk, exact: true }).last()).toHaveAttribute(
    "href",
    "/productos/atk-a9-plus-2-0?color=azul"
  );

  await page.goto("/buscar?q=Mouse%20con%20variantes%20ambiguas&stock=1");
  const duplicate = page.getByRole("heading", { name: "Mouse con variantes ambiguas QA" });
  const exactLink = duplicate.getByRole("link");
  await expect(exactLink).toHaveAttribute(
    "href",
    "/productos/mouses-qa-ambiguous?color=id-33000000-0000-4000-8500-000000000011"
  );
  await exactLink.click();
  await expect(page.getByTestId("variant-sku")).toContainText("MOUSE-QA-AMBIGUOUS-1");
});
