// Local production builds only. Never post fixtures to a deployed storefront.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { join } from "node:path";

const mode = process.argv[2];
const port = { baseline: 3465, next: 3464, worker: 3466 }[mode];
assert(port && process.env.SUPPORT_QA_EVIDENCE);
const origin = "http://127.0.0.1:" + port;
const output = process.env.SUPPORT_QA_EVIDENCE;
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const context = await browser.newContext({ reducedMotion: "reduce", serviceWorkers: "block" });
const marker = "qa-" + crypto.randomUUID().slice(0, 8);
const metrics = [];
const leaks = [];
await context.route("**/*", (route) => {
  const url = new URL(route.request().url());
  if (url.hostname !== "127.0.0.1") {
    if ((url.href + (route.request().postData() || "")).includes(marker)) leaks.push(url.hostname);
    return route.abort();
  }
  return route.continue();
});
const page = await context.newPage();
const client = await context.newCDPSession(page);
await client.send("Performance.enable");
await page.addInitScript(() => {
  window.qaPerformance = { cls: 0, lcp: 0 };
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) if (!e.hadRecentInput) window.qaPerformance.cls += e.value;
  }).observe({ type: "layout-shift", buffered: true });
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) window.qaPerformance.lcp = e.startTime;
  }).observe({ type: "largest-contentful-paint", buffered: true });
});
async function dismiss() {
  const dialog = page.locator("dialog[open]").first();
  if (await dialog.isVisible()) await page.keyboard.press("Escape");
}
try {
  for (const path of ["contacto", "distribuidores", "tienda-oficial", "preguntas-frecuentes"]) {
    const url = origin + "/soporte/" + path;
    for (const width of [360, 390, 430, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: width > 1024 ? 900 : 844 });
      assert.equal((await page.goto(url)).status(), 200);
      const form = page.locator("form").filter({ has: page.locator('[name="message"]') });
      await form.scrollIntoViewIfNeeded();
      await dismiss();
      await expect(form).toBeVisible();
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (width === 390 || width === 1440) {
        await form.screenshot({
          path: join(output, mode + "-" + path + "-" + width + ".png"),
          animations: "disabled",
        });
        const timing = await page.evaluate(() => {
          const n = performance.getEntriesByType("navigation")[0];
          return {
            ...window.qaPerformance,
            ttfb: n.responseStart - n.requestStart,
            duration: n.duration,
            js: performance
              .getEntriesByType("resource")
              .filter((r) => r.name.includes("/chunks/") && r.name.split("?")[0].endsWith(".js"))
              .reduce((s, r) => s + r.encodedBodySize, 0),
          };
        });
        const cpu = (await client.send("Performance.getMetrics")).metrics.find(
          (m) => m.name === "TaskDuration"
        ).value;
        metrics.push({ path, width, ...timing, rendererTaskSeconds: cpu });
      }
    }
    if (mode === "baseline") continue;
    const field = (name) => page.locator('form [name="' + name + '"]');
    await expect(field("privacyNotice")).not.toBeChecked();
    await field("privacyNotice").check();
    await field("name").fill("Consulta de prueba");
    await field("email").fill(marker + "@example.invalid");
    await field("message").fill("Mensaje aislado " + marker);
    if (path === "contacto") await field("topic").selectOption({ index: 1 });
    if (path === "distribuidores") {
      await field("company").fill("Distribuidor de prueba");
      await field("city").fill("Lima");
      await field("phone").fill("999000000");
      await field("businessType").selectOption({ index: 1 });
    }
    await dismiss();
    await page
      .locator("form")
      .filter({ has: page.locator('[name="message"]') })
      .locator('[type="submit"]')
      .focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText(/Tu nÃºmero de consulta es GP-/)).toBeVisible({ timeout: 20000 });
    assert(!page.url().includes(marker));
  }
  if (mode !== "baseline") {
    await page.goto(origin + "/admin/consultas");
    await expect(page).toHaveURL(/\/auth\/login/);
    const session = await fetch("http://127.0.0.1:3468/auth/v1/token?grant_type=password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "qa-support@example.invalid",
        password: "local-test-fixture-password-44",
      }),
    }).then((r) => r.json());
    assert(session.access_token, "Falta la sesiÃ³n del proveedor de identidad aislado");
    await context.addCookies([
      {
        name: "sb-127-auth-token",
        value: "base64-" + Buffer.from(JSON.stringify(session)).toString("base64url"),
        url: origin,
      },
    ]);
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(origin + "/admin/consultas");
      await expect(page.getByRole("heading", { name: "Consultas", exact: true })).toBeVisible();
      await page.locator('[name="q"]').fill(marker + "@example.invalid");
      await page.getByRole("button", { name: "Buscar consultas" }).click();
      const results = page.locator('a[href^="/admin/consultas/"]');
      await expect(results).toHaveCount(4);
      assert(!page.url().includes(marker));
      await page.screenshot({ path: join(output, mode + "-bandeja-" + width + ".png") });
      await results.first().click();
      await expect(page.getByText("Mensaje aislado " + marker)).toBeVisible();
      await page.screenshot({ path: join(output, mode + "-detalle-" + width + ".png") });
      const note = page.getByLabel("Nota interna");
      await note.fill("Nota sintÃ©tica " + width);
      await page.getByRole("button", { name: "Guardar nota" }).click();
      await expect(page.getByText("Nota sintÃ©tica " + width, { exact: true })).toBeVisible();
      await page.locator('select[name="priority"]').selectOption("Alta");
      await page.locator('select[name="assignee"]').selectOption({ index: 1 });
      await page.getByRole("button", { name: "Guardar y marcar como leÃ­da" }).click();
      await expect(page.getByText("Cambio administrativo", { exact: true }).first()).toBeVisible();
    }
  }
  assert.deepEqual(leaks, []);
  console.log(mode + " aprobado");
} finally {
  await writeFile(join(output, mode + "-metricas.json"), JSON.stringify(metrics, null, 2));
  await browser.close();
}
