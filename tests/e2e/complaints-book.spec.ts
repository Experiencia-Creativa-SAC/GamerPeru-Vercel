import { createServer, type Server } from "node:http";
import { generateKeyPairSync, randomInt, randomUUID, sign } from "node:crypto";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";

const address = "http://127.0.0.1:8439";
const authAddress = "http://127.0.0.1:54741";
const book = "/libro-de-reclamaciones";
const fixtureId = randomUUID().slice(0, 8);
const db = postgres("postgres://postgres:postgres@127.0.0.1:55493/postgres", { max: 1 });
const owner = randomUUID(),
  support = randomUUID(),
  visitor = randomUUID();
const jwtKey = generateKeyPairSync("ec", { namedCurve: "P-256" });
const scopedKey = {
  ...jwtKey.publicKey.export({ format: "jwk" }),
  kid: "qa-complaints-" + randomUUID(),
  alg: "ES256",
  use: "sig",
};
let auth: Server;
let registeredFolio: string;
const standby = process.env.GP_COMPLAINTS_TEST_STANDBY === "true";

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

function fixtureSession(id: string) {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + 1800;
  const user = {
    id,
    email: "synthetic-staff@example.test",
    aud: "authenticated",
    role: "authenticated",
  };
  const payload =
    encode({ alg: "ES256", kid: scopedKey.kid, typ: "JWT" }) +
    "." +
    encode({
      ...user,
      sub: id,
      iat: now,
      exp,
      iss: authAddress + "/auth/v1",
      session_id: randomUUID(),
    });
  const signature = sign("sha256", Buffer.from(payload), {
    key: jwtKey.privateKey,
    dsaEncoding: "ieee-p1363",
  }).toString("base64url");
  return (
    "base64-" +
    encode({
      access_token: payload + "." + signature,
      refresh_token: "fixture-refresh",
      expires_at: exp,
      expires_in: 1800,
      token_type: "bearer",
      user,
    })
  );
}

test.beforeAll(async () => {
  const [marker] = await db<
    { present: boolean }[]
  >`SELECT to_regclass('complaints_book.intakes') IS NOT NULL AS present`;
  if (!marker?.present)
    throw new Error("Se requiere la base PostgreSQL aislada del Libro en 127.0.0.1:55493.");
  await db`INSERT INTO auth.users (id,email) VALUES (${owner},'synthetic-owner@example.test'),(${support},'synthetic-support@example.test'),(${visitor},'synthetic-visitor@example.test')`;
  await db`INSERT INTO public.user_roles(auth_user_id,role_id) SELECT ${owner},id FROM public.roles WHERE name='SUPER_ADMIN'`;
  await db`INSERT INTO public.user_roles(auth_user_id,role_id) SELECT ${support},id FROM public.roles WHERE name='ADMIN_SUPPORT'`;
  await db`INSERT INTO public.user_roles(auth_user_id,role_id) SELECT ${visitor},id FROM public.roles WHERE name='CUSTOMER'`;
  auth = createServer((request, response) => {
    if (request.url === "/auth/v1/.well-known/jwks.json") {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ keys: [scopedKey] }));
      return;
    }
    response.writeHead(404);
    response.end();
  });
  await new Promise<void>((resolve, reject) =>
    auth.once("error", reject).listen(54741, "127.0.0.1", resolve)
  );
});
test.afterAll(async () => {
  await db.end();
  if (auth) await new Promise<void>((resolve) => auth.close(() => resolve()));
});

async function fillSheet(page: Page, mobile: boolean) {
  await page.locator('[name="consumerName"]').fill("Consumidor sintético");
  await page.locator('[name="consumerDocumentNumber"]').fill(String(randomInt(10000000, 99999999)));
  await page
    .locator('[name="consumerEmail"]')
    .fill("synthetic-consumer-" + fixtureId + "@example.test");
  if (mobile) {
    await page.getByLabel("El consumidor es menor de edad").check();
    await page.locator('[name="representativeName"]').fill("Representante sintético");
    await page
      .locator('[name="representativeDocumentNumber"]')
      .fill(String(randomInt(10000000, 99999999)));
    await page
      .locator('[name="representativeEmail"]')
      .fill("synthetic-representative-" + fixtureId + "@example.test");
  }
  await page.locator('[name="subject"]').fill("Periférico ficticio");
  await page.locator('[name="amount"]').fill("27.50");
  await page.locator(mobile ? '[value="queja"]' : '[value="reclamo"]').check();
  await page
    .locator('[name="detail"]')
    .fill("Detalle privado sintético <script>no-ejecutar</script>. " + randomUUID() + "");
  await page.locator('[name="request"]').fill("Solicito una respuesta de prueba.");
  await page
    .locator('[name="signature"]')
    .fill(mobile ? "Representante sintético" : "Consumidor sintético");
  await page
    .locator('[name="emailConfirmation"]')
    .fill(
      mobile
        ? "synthetic-representative-" + fixtureId + "@example.test"
        : "synthetic-consumer-" + fixtureId + "@example.test"
    );
}

for (const mobile of [false, true]) {
  test(
    "registra y descarga una hoja en " + (mobile ? "móvil" : "escritorio"),
    async ({ page }, info) => {
      test.skip(standby, "Admisión virtual inactiva en el respaldo");
      await page.setViewportSize(
        mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }
      );
      await page.addInitScript(() => {
        localStorage.setItem("gp-analytics-consent-v1", "granted");
        localStorage.setItem("gp-clarity-consent-v1", "granted");
      });
      const external: string[] = [];
      const analytics = /google-analytics|googletagmanager|clarity\.ms|sentry\.io/;
      await page.route("**/*", (route) => {
        const url = route.request().url();
        if (analytics.test(url)) external.push(url);
        if (!url.startsWith(address) && !url.startsWith(authAddress)) return route.abort();
        return route.continue();
      });
      await page.goto("/");
      const notice = page.locator("footer").getByRole("link", { name: "Libro de Reclamaciones" });
      await expect(notice).toBeVisible();
      await expect(notice).toHaveAttribute("href", book);
      await expect(notice).toContainText("Presenta aquí un reclamo o una queja.");
      const refusal = page.locator("footer").getByRole("link", { name: /escribe a Indecopi/i });
      await expect(refusal).toHaveAttribute("href", "mailto:libroreclamaciones@indecopi.gob.pe");
      await notice.locator("..").screenshot({
        path: info.outputPath(mobile ? "aviso-movil.png" : "aviso-escritorio.png"),
        animations: "disabled",
      });
      const documentResponse = page.waitForResponse(
        (response) =>
          response.url() === address + book && response.request().resourceType() === "document"
      );
      await notice.focus();
      await expect(notice).toBeFocused();
      await notice.press("Enter");
      const response = await documentResponse;
      expect(response.headers()["cache-control"]).toContain("no-store");
      external.length = 0;
      await expect(
        page.getByRole("heading", { name: "Libro de Reclamaciones", exact: true })
      ).toBeVisible();
      await expect(
        page.locator("footer").getByRole("link", { name: "Libro de Reclamaciones" })
      ).toHaveAttribute("href", book);
      await expect(
        page.locator("address").getByText("contacto@xpcreativa.com", { exact: true })
      ).toBeVisible();
      await expect(page.getByRole("button", { name: "Registrar hoja" })).toBeEnabled();
      expect(
        (
          await new AxeBuilder({ page })
            .include("main form")
            .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
            .analyze()
        ).violations
      ).toEqual([]);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
      ).toBe(true);
      await page.screenshot({
        path: test.info().outputPath(mobile ? "hoja-movil.png" : "hoja-escritorio.png"),
        fullPage: true,
        animations: "disabled",
      });
      await fillSheet(page, mobile);
      const posted = page.waitForResponse(
        (r) => r.url().endsWith("/api" + book) && r.request().method() === "POST"
      );
      await page.getByRole("button", { name: "Registrar hoja" }).click();
      const accepted = await posted;
      expect(accepted.status()).toBe(201);
      expect(accepted.headers()["cache-control"]).toContain("no-store");
      const result = await accepted.json();
      if (!mobile) registeredFolio = result.receipt.folio;
      await expect(page.getByRole("heading", { name: "Constancia registrada" }))
        .toBeFocused({ timeout: 100 })
        .catch(async () => {
          await expect(page.getByRole("region", { name: "Constancia registrada" })).toBeFocused();
        });
      await expect(page.locator("pre")).toContainText(result.receipt.folio);
      await expect(page.locator("pre")).toContainText("<script>no-ejecutar</script>");
      const downloadPromise = page.waitForEvent("download");
      await page.getByRole("button", { name: "Descargar constancia" }).click();
      expect((await downloadPromise).suggestedFilename()).toBe("hoja-de-reclamacion.txt");
      await page.evaluate(() => {
        window.print = () => {
          document.body.dataset.printed = "true";
        };
      });
      await page.getByRole("button", { name: "Imprimir" }).click();
      await expect(page.locator("body")).toHaveAttribute("data-printed", "true");
      expect(page.url()).toBe(address + book);
      expect(external).toEqual([]);
      await page.screenshot({
        path: info.outputPath(mobile ? "constancia-movil.png" : "constancia-escritorio.png"),
        fullPage: true,
        animations: "disabled",
      });
    }
  );
}

test("rechaza el origen externo, la consulta por folio y la gestión anónima", async ({
  request,
}) => {
  test.skip(standby, "Admisión virtual inactiva en el respaldo");
  const api = "/api" + book;
  expect((await request.get(api + "?folio=2026-000001")).status()).toBe(405);
  for (const site of ["cross-site", "same-site"]) {
    expect(
      (
        await request.post(api, {
          form: {},
          headers: {
            Origin: "null",
            "Sec-Fetch-Site": site,
            "Sec-Fetch-Mode": "navigate",
            "Sec-Fetch-Dest": "document",
          },
        })
      ).status()
    ).toBe(403);
  }
  expect(
    (await request.post(api, { form: {}, headers: { Origin: "https://example.test" } })).status()
  ).toBe(403);
  expect(
    (
      await request.post("/api/admin" + book, {
        data: { operation: "list" },
        headers: { Origin: address },
      })
    ).status()
  ).toBe(401);
});

test("administración con RBAC real, constancia y exportación restringida", async ({
  browser,
}, info) => {
  test.skip(standby, "Validación de la candidata");
  const ctx = await browser.newContext({
    baseURL: address,
    viewport: { width: 1440, height: 900 },
  });
  try {
    const install = (id: string) =>
      ctx.addCookies([{ name: "sb-127-auth-token", value: fixtureSession(id), url: address }]);
    await install(visitor);
    const blocked = await ctx.request.post("/api/admin" + book, {
      data: { operation: "list", folio: "", state: "", page: 1 },
      headers: { Origin: address },
    });
    expect(blocked.status()).toBe(403);
    await install(support);
    expect(
      (
        await ctx.request.post("/api/admin" + book, {
          data: { operation: "export", from: "2026-01-01", to: "2027-12-31" },
          headers: { Origin: address },
        })
      ).status()
    ).toBe(403);
    await install(owner);
    const page = await ctx.newPage();
    await page.goto("/admin" + book);
    await expect(page.getByRole("heading", { name: "Hojas registradas" })).toBeVisible();
    await page.getByLabel("Número de hoja").fill(registeredFolio);
    await page.getByRole("button", { name: "Buscar", exact: true }).click();
    await page.getByRole("button", { name: "Hoja " + registeredFolio }).click();
    await expect(page.getByRole("heading", { name: "Hoja " + registeredFolio })).toBeVisible();
    await page.locator("select[name=state]").last().selectOption("en_atencion");
    await page.getByRole("button", { name: "Guardar gestión" }).click();
    await expect(page.getByText("Cambio guardado.", { exact: true })).toBeVisible();
    await page.locator("summary").filter({ hasText: "Consultar hoja original" }).click();
    await expect(page.locator("pre")).toContainText("Periférico ficticio");
    await page.screenshot({
      path: info.outputPath("administracion-escritorio.png"),
      fullPage: true,
      animations: "disabled",
    });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    ).toBe(true);
    await page.screenshot({
      path: info.outputPath("administracion-movil.png"),
      fullPage: true,
      animations: "disabled",
    });
    const exported = await ctx.request.post("/api/admin" + book, {
      data: { operation: "export", from: "2026-01-01", to: "2099-12-31" },
      headers: { Origin: address },
    });
    expect(exported.status()).toBe(200);
    expect(exported.headers()["cache-control"]).toContain("no-store");
    expect(
      (await exported.json()).records.some(
        (item: { receipt: { folio: string } }) => item.receipt.folio === registeredFolio
      )
    ).toBe(true);
  } finally {
    await ctx.close();
  }
});

test("respaldo compatible conserva el aviso, los casos y la cola", async ({
  browser,
  request,
}, info) => {
  test.skip(!standby, "El respaldo requiere admisión virtual inactiva");
  const [existing] = await db<{ id: string; folio: string; queued: number }[]>`
    SELECT i.id, i.year::text || '-' || lpad(i.number::text, 6, '0') AS folio,
      (SELECT count(*)::int FROM complaints_book.mail m WHERE m.intake_id=i.id AND m.state='pendiente') AS queued
    FROM complaints_book.intakes i
    WHERE EXISTS (SELECT 1 FROM complaints_book.mail m WHERE m.intake_id=i.id AND m.state='pendiente')
    ORDER BY i.registered_at DESC LIMIT 1`;
  expect(existing?.queued).toBeGreaterThan(0);
  const blocked = await request.post("/api" + book, { headers: { Origin: address }, form: {} });
  expect(blocked.status()).toBe(503);
  const ctx = await browser.newContext({ baseURL: address, viewport: { width: 390, height: 844 } });
  try {
    const page = await ctx.newPage();
    await page.goto(book);
    await expect(page.getByText(/El registro virtual no está disponible/)).toBeVisible();
    await expect(page.getByText(/solicita el Libro de Respaldo físico en/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Registrar hoja" })).toHaveCount(0);
    await page.screenshot({ path: info.outputPath("respaldo-movil.png"), fullPage: true });
    await ctx.addCookies([
      { name: "sb-127-auth-token", value: fixtureSession(owner), url: address },
    ]);
    const restored = await ctx.request.post("/api/admin" + book, {
      data: { operation: "read", id: existing!.id },
      headers: { Origin: address },
    });
    expect(restored.status()).toBe(200);
    const data = await restored.json();
    expect(data.complaint.receipt.folio).toBe(existing!.folio);
    expect(
      data.complaint.mail.filter((mail: { state: string }) => mail.state === "pendiente")
    ).toHaveLength(existing!.queued);
  } finally {
    await ctx.close();
  }
});

test("entrega una hoja imprimible sin JavaScript", async ({ browser }) => {
  test.skip(standby, "Admisión virtual inactiva en el respaldo");
  const ctx = await browser.newContext({ baseURL: address, javaScriptEnabled: false });
  try {
    const page = await ctx.newPage();
    await page.goto(book);
    await page.getByRole("button", { name: "Registrar hoja" }).focus();
    await expect(page.getByRole("button", { name: "Registrar hoja" })).toBeFocused();
    await fillSheet(page, false);
    await page.locator('[name="consumerDocumentNumber"]').fill("12345673");
    await page.locator('[name="channel"]').selectOption("domicilio");
    await page.locator('[name="consumerAddress"]').fill("Domicilio sintético en Lima");
    await page.locator('[name="consumerEmail"]').fill("");
    await page.locator('[name="emailConfirmation"]').fill("");
    const response = page.waitForResponse((r) => r.url() === address + "/api" + book);
    await page.getByRole("button", { name: "Registrar hoja" }).press("Enter");
    const registered = await response;
    const headers = await registered.request().allHeaders();
    expect(
      registered.status(),
      [
        headers.origin,
        headers["sec-fetch-site"],
        headers["sec-fetch-mode"],
        headers["sec-fetch-dest"],
      ].join(" ")
    ).toBe(201);
    expect(registered.headers()["content-security-policy"]).toContain("default-src 'none'");
    await expect(
      page.getByRole("heading", { name: "Constancia registrada · imprime esta página" })
    ).toBeVisible();
    await expect(page.locator("pre")).toContainText("<script>no-ejecutar</script>");
    expect(new URL(page.url()).search).toBe("");
  } finally {
    await ctx.close();
  }
});
