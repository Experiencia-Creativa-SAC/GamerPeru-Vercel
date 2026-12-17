import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { createServerClient } from "@supabase/ssr";
import postgres from "postgres";
import {
  assertLocalDatabaseTarget,
  assertLocalSupabaseApiTarget,
} from "../../src/lib/admin/test-target-guard";
import { ADMIN_E2E_PASSWORD, ADMIN_E2E_USERS } from "../e2e/helpers/admin-fixtures";

type Mode =
  "normal" | "no-body" | "partial" | "no-head" | "no-get" | "error" | "no-range" | "short";
const prefix = `qa-upload-deadline-${randomUUID()}`;
const png = readFileSync("public/media/mega-menu/angulo-2.png");
const storageOrigin = "http://127.0.0.1:9198";
const bucketPath = "/gp-test-upload-deadline/";
const uploads = "/api/admin/media/uploads";
const sql = postgres(assertLocalDatabaseTarget(process.env.DATABASE_URL), { max: 2 });
const supabaseUrl = assertLocalSupabaseApiTarget(process.env.NEXT_PUBLIC_SUPABASE_URL);
const objects = new Map<string, { bytes: Buffer; mime: string }>();
let mode: Mode = "normal";
let cookie: string;
let transfers = 0;
let rangedReads = 0;
const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", storageOrigin);
  if (!url.pathname.startsWith(`${bucketPath}library/images/${prefix}-`)) {
    res.writeHead(404).end();
    return;
  }
  if (req.method === "PUT" && url.searchParams.has("X-Amz-Signature")) {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk as Buffer));
    const bytes = Buffer.concat(chunks);
    objects.set(url.pathname, { bytes, mime: String(req.headers["content-type"]) });
    transfers++;
    res.writeHead(200).end();
    return;
  }
  const object = objects.get(url.pathname);
  if (!object || !req.headers.authorization?.startsWith("AWS4-HMAC-SHA256 ")) {
    res.writeHead(403).end();
    return;
  }
  const mediaHeaders = { "content-type": object.mime };
  if (req.method === "HEAD") {
    if (mode !== "no-head")
      res.writeHead(200, { ...mediaHeaders, "content-length": object.bytes.length }).end();
    return;
  }
  if (req.method === "DELETE") {
    objects.delete(url.pathname);
    res.writeHead(204).end();
    return;
  }
  if (req.method !== "GET" || req.headers.range !== "bytes=0-4095") {
    res.writeHead(400).end();
    return;
  }
  rangedReads++;
  if (mode === "no-get") return;
  if (mode === "error") {
    res.writeHead(503).flushHeaders();
    res.write("storage unavailable");
    return;
  }
  if (mode === "no-range") {
    res.writeHead(200, { ...mediaHeaders, "content-length": object.bytes.length });
    res.write(object.bytes.subarray(0, 4096));
    return;
  }
  if (mode === "short") {
    res.writeHead(206, { ...mediaHeaders, "content-length": 64 }).end(object.bytes.subarray(0, 64));
    return;
  }
  const length = 4096;
  res.writeHead(206, {
    ...mediaHeaders,
    "content-length": length,
    "content-range": `bytes 0-${length - 1}/${object.bytes.length}`,
  });
  if (mode === "no-body") res.flushHeaders();
  else if (mode === "partial") res.write(object.bytes.subarray(0, 64));
  else res.end(object.bytes.subarray(0, length));
});

test.beforeAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(9198, "127.0.0.1", resolve);
  });
  const client = createServerClient(
    supabaseUrl,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => [],
        setAll: (cookies) => {
          cookie = cookies.map(({ name, value }) => `${name}=${value}`).join("; ");
        },
      },
    }
  );
  const { error } = await client.auth.signInWithPassword({
    email: ADMIN_E2E_USERS.superadmin.email,
    password: ADMIN_E2E_PASSWORD,
  });
  expect(error).toBeNull();
  expect(cookie).toBeTruthy();
});

test.afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  try {
    await sql.begin(async (tx) => {
      const pattern = `library/images/${prefix}-%`;
      const [budget] = await tx`select
        coalesce(sum(declared_size_bytes) filter(where status='READY'),0)::integer as used,
        coalesce(sum(declared_size_bytes) filter(where status='PENDING'),0)::integer as reserved
        from media_uploads where object_key like ${pattern}`;
      await tx`update media_storage_budget
        set used_bytes=used_bytes-${budget!.used}, reserved_bytes=reserved_bytes-${budget!.reserved}
        where id=1`;
      await tx`delete from audit_events where target_id in
        (select id::text from media_assets where object_key like ${pattern})`;
      await tx`delete from media_uploads where object_key like ${pattern}`;
      await tx`delete from media_assets where object_key like ${pattern}`;
    });
  } finally {
    await sql.end();
  }
});

async function upload(request: APIRequestContext, origin: string, label: string, bytes = png) {
  const headers = { origin, cookie };
  const init = await request.post(uploads, {
    headers,
    data: {
      purpose: "library_image",
      fileName: `${prefix}-${label}.png`,
      mimeType: "image/png",
      fileSizeBytes: bytes.length,
    },
  });
  expect(init.status(), await init.text()).toBe(200);
  const { uploadId, putUrl, requiredHeaders } = await init.json();
  const target = new URL(putUrl);
  expect(target.origin).toBe(storageOrigin);
  expect(target.pathname.startsWith(`${bucketPath}library/images/${prefix}-`)).toBe(true);
  const put = await request.put(putUrl, { headers: requiredHeaders, data: bytes });
  expect(put.status()).toBe(200);
  return {
    uploadId: uploadId as string,
    path: target.pathname,
    confirm: () =>
      request.post(`${uploads}/complete`, {
        headers,
        data: { purpose: "library_image", uploadId },
        timeout: 16_000,
      }),
  };
}

async function expectPending(id: string) {
  const [row] = await sql`select status, media_asset_id from media_uploads where id=${id}`;
  expect(row).toMatchObject({ status: "PENDING", media_asset_id: null });
  const assets = await sql`select a.id from media_assets a
    join media_uploads u on u.object_key=a.object_key where u.id=${id}`;
  expect(assets).toHaveLength(0);
}

for (const scenario of ["no-body", "partial", "no-head", "no-get"] as const) {
  test(`504 y sin registro ante ${scenario}`, async ({ request, baseURL }) => {
    const staged = await upload(request, baseURL!, scenario);
    mode = scenario;
    const start = performance.now();
    const response = await staged.confirm();
    const elapsed = Math.round(performance.now() - start);
    expect(response.status(), await response.text()).toBe(504);
    expect(await response.json()).toMatchObject({ code: "DIRECT_UPLOAD_STORAGE_TIMEOUT" });
    expect(elapsed).toBeGreaterThanOrEqual(9800);
    expect(elapsed).toBeLessThan(14_000);
    console.log(`${scenario}: ${elapsed} ms`);
    await expectPending(staged.uploadId);
    expect(objects.has(staged.path)).toBe(true);

    if (scenario === "partial") {
      // The same upload id and object are retried. Concurrent confirmation and replay use one asset.
      const puts = transfers;
      mode = "normal";
      const confirmations = await Promise.all([staged.confirm(), staged.confirm()]);
      for (const confirmation of confirmations) expect(confirmation.status()).toBe(200);
      const [first, second] = await Promise.all(confirmations.map((response) => response.json()));
      expect(second.mediaAssetId).toBe(first.mediaAssetId);
      const reads = rangedReads;
      expect((await (await staged.confirm()).json()).mediaAssetId).toBe(first.mediaAssetId);
      expect(rangedReads).toBe(reads);
      expect(transfers).toBe(puts);
      const assets = await sql`select a.id, u.status from media_assets a
        join media_uploads u on a.object_key=u.object_key where u.id=${staged.uploadId}`;
      expect(assets).toEqual([{ id: first.mediaAssetId, status: "READY" }]);
      const audit = await sql`select id from audit_events
        where action='catalog:media:upload' and target_id=${first.mediaAssetId}`;
      expect(audit).toHaveLength(1);
    }
  });
}

for (const scenario of ["error", "short"] as const) {
  test(`503 recuperable ante ${scenario}`, async ({ request, baseURL }) => {
    const staged = await upload(request, baseURL!, scenario);
    mode = scenario;
    const start = performance.now();
    const response = await staged.confirm();
    expect(response.status(), await response.text()).toBe(503);
    expect(await response.json()).toMatchObject({ code: "DIRECT_UPLOAD_STORAGE_UNAVAILABLE" });
    expect(performance.now() - start).toBeLessThan(8000);
    await expectPending(staged.uploadId);
    expect(objects.has(staged.path)).toBe(true);
  });
}

test("acepta un prefijo completo cuando el proveedor ignora Range y deja el resto abierto", async ({
  request,
  baseURL,
}) => {
  const staged = await upload(request, baseURL!, "no-range");
  mode = "no-range";
  const response = await staged.confirm();
  expect(response.status(), await response.text()).toBe(200);
  expect(await response.json()).toMatchObject({
    mimeType: "image/png",
    width: png.readUInt32BE(16),
    height: png.readUInt32BE(20),
  });
  expect(objects.has(staged.path)).toBe(true);
});

test("rechaza un archivo con firma inválida y elimina únicamente el objeto de prueba", async ({
  request,
  baseURL,
}) => {
  const staged = await upload(request, baseURL!, "invalid", Buffer.alloc(png.length));
  mode = "normal";
  const response = await staged.confirm();
  expect(response.status(), await response.text()).toBe(422);
  expect(await response.json()).toMatchObject({ code: "DIRECT_UPLOAD_SIGNATURE_MISMATCH" });
  const [row] =
    await sql`select status, media_asset_id from media_uploads where id=${staged.uploadId}`;
  expect(row).toMatchObject({ status: "REJECTED", media_asset_id: null });
  expect(objects.has(staged.path)).toBe(false);
});
