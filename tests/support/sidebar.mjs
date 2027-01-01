// Dedicated disposable database and local GoTrue. The running Next build uses the same database.
import assert from "node:assert/strict";
import { randomUUID, randomBytes, createCipheriv } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";

const origin = "http://127.0.0.1:3450";
const authUrl = "http://127.0.0.1:54321";
const db = postgres("postgres://postgres:synthetic-local-only@127.0.0.1:56450/postgres", {
  max: 1,
});
const output = process.env.SUPPORT_QA_EVIDENCE;
assert(output && process.env.LOCAL_QA_SERVICE_KEY);
const auth = createClient(authUrl, process.env.LOCAL_QA_SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const users = [];
const browser = await chromium.launch({ channel: "chrome" });

function seal(value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.alloc(32, 1), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64");
}

async function operator(role) {
  const email = "qa-menu-" + randomUUID() + "@example.invalid",
    password = randomUUID() + "Qa!";
  const account = await auth.auth.admin.createUser({ email, password, email_confirm: true });
  if (account.error) throw account.error;
  const id = account.data.user.id;
  users.push(id);
  await db`insert into auth.users(id) values(${id})`;
  await db`insert into public.user_roles(auth_user_id,role_id) select ${id},id from public.roles where name=${role}`;
  await db`insert into public.customer_profiles(id,auth_user_id,first_name,last_name) values(${randomUUID()},${id},'Equipo','de prueba')`;
  const client = createClient(authUrl, process.env.LOCAL_QA_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const session = await client.auth.signInWithPassword({ email, password });
  if (session.error) throw session.error;
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
  );
  await context.addCookies([
    {
      url: origin,
      name: "sb-host-auth-token",
      value: "base64-" + Buffer.from(JSON.stringify(session.data.session)).toString("base64url"),
    },
  ]);
  return context;
}

const api = "/api/admin/support-pending";
async function total(context, count) {
  const res = await context.request.get(origin + api);
  assert.equal(res.status(), 200);
  assert.match(res.headers()["cache-control"], /private.*no-store/);
  assert.deepEqual(await res.json(), { count });
}

try {
  const [target] =
    await db`select shobj_description(oid,'pg_database') as description from pg_database where datname=current_database()`;
  assert.equal(target.description, "GamerPeru isolated support sidebar QA");
  await mkdir(output, { recursive: true });
  const admin = await operator("SUPER_ADMIN"),
    support = await operator("ADMIN_SUPPORT"),
    catalog = await operator("ADMIN_CATALOG");
  const guest = await browser.newContext();
  assert.equal((await guest.request.get(origin + api)).status(), 401);
  assert.equal((await catalog.request.get(origin + api)).status(), 403);
  const forbidden = await catalog.newPage();
  await forbidden.goto(origin + "/admin/products");
  await expect(forbidden.getByRole("link", { name: /^Consultas/ })).toHaveCount(0);
  const page = await admin.newPage();
  const nav = page.getByRole("navigation", { name: "Secciones del panel", exact: true });
  const link = nav.getByRole("link", { name: /^Consultas/ });
  const sender = seal(JSON.stringify({ name: "Consulta sintética", email: "qa@example.invalid" }));
  const original = seal("Mensaje de prueba de la bandeja.");
  // Only fixtures in this disposable database; transport preferences are never enabled.
  const [prefs] = await db`select telegram,acknowledgement from support_desk.preferences`;
  assert.deepEqual(prefs, { telegram: false, acknowledgement: false });
  await db`update support_desk.inquiries set status='Archivada' where fingerprint='qa-menu'`;
  await total(support, 0);
  await page.goto(origin + "/admin/inventario");
  await expect(link).toHaveAttribute("href", "/admin/consultas");
  await link.click();
  await expect(
    page.getByRole("heading", { name: "Bandeja de entrada", exact: true })
  ).toBeVisible();
  await expect(link).toHaveAttribute("aria-current", "page");
  await expect(link).toHaveText("Consultas");
  const capture = async (name) =>
    page.screenshot({ path: join(output, name + ".png"), animations: "disabled" });
  await capture("cero");
  let last = 0;
  for (const count of [1, 9, 10, 99, 100]) {
    // One original plus an internal note per case; only case rows count.
    await db`with cases as (
      insert into support_desk.inquiries(request_key,fingerprint,source,topic,sender,search_keys,status,read_at)
      select gen_random_uuid(),'qa-menu','contacto','Otro tema',${sender},'{}',case when n%2=0 then 'En atención' else 'Nueva' end,now()
      from generate_series(1,${count - last}::int) as n returning id)
      insert into support_desk.entries(inquiry_id,kind,body) select id,kind,${original} from cases cross join (values ('original'),('note')) as kinds(kind)`;
    last = count;
    await total(admin, count);
    if (count !== 1) await page.reload();
    await expect(link).toHaveAccessibleName(new RegExp(count + " pendientes"), { timeout: 75000 });
    await expect(link.locator('[aria-hidden="true"]').last()).toHaveText(
      count === 100 ? "99+" : String(count)
    );
  }
  await capture("escritorio");
  await page.getByRole("button", { name: "Contraer menú lateral" }).click();
  await expect(link).toHaveAccessibleName(/100 pendientes/);
  await capture("contraido");
  await page.getByRole("button", { name: "Expandir menú lateral" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Abrir menú de navegación" }).click();
  const mobile = page.getByRole("navigation", { name: "Secciones del panel móvil" });
  await expect(mobile.getByRole("link", { name: /Consultas.*100 pendientes/ })).toBeVisible();
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await capture("movil");
  await page.getByRole("button", { name: "Cerrar menú de navegación" }).click();
  await page.setViewportSize({ width: 1440, height: 900 });
  const records = await page
    .locator('main a[href^="/admin/consultas/"]')
    .evaluateAll((els) => els.slice(0, 3).map((e) => e.href));
  assert.equal(records.length, 3);
  for (const [i, status] of ["Respondida", "Resuelta", "Archivada"].entries()) {
    await page.goto(records[i]);
    await expect(link).toHaveAttribute("aria-current", "page");
    await total(admin, 100 - i);
    await page
      .locator("form:visible")
      .filter({ has: page.getByRole("button", { name: "Guardar y marcar como leída" }) })
      .locator('select[name="status"]')
      .selectOption(status);
    await page.getByRole("button", { name: "Guardar y marcar como leída" }).click();
    await expect(link).toHaveAccessibleName(new RegExp(99 - i + " pendientes"), { timeout: 15000 });
    await total(support, 99 - i);
  }
  assert.equal((await db`select count(*)::int n from support_desk.outbox`)[0].n, 0);
  console.log(
    "PASS: 0,1,9,10,99,100; roles, bandeja, detalles, tres transiciones, escritorio, móvil y menú contraído. Cola vacía."
  );
} finally {
  await browser.close();
  for (const id of users) {
    const result = await auth.auth.admin.deleteUser(id);
    if (result.error) console.error("No se pudo retirar una cuenta sintética local.");
  }
  await db.end();
}
