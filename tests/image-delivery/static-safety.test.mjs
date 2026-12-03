import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const guard = fileURLToPath(new URL("../../scripts/check-image-safety.mjs", import.meta.url));
const safe = {
  preview_urls: false,
  images: { url_transformations: { enabled: false } },
};

test("blocks transformation code and missing or unsafe inherited Cloudflare settings", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "gamerperu-images-safety-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await Promise.all(["public", "scripts", "src"].map((name) => mkdir(join(dir, name))));
  const config = (value) => writeFile(join(dir, "wrangler.jsonc"), JSON.stringify(value));
  const run = () => spawnSync(process.execPath, [guard], { cwd: dir, encoding: "utf8" });
  assert.match(run().stderr, /Missing production Wrangler/);
  await config(safe);
  assert.equal(run().status, 0);
  for (const unsafe of [
    { ...safe, images: { ...safe.images, binding: "RESIZE" } },
    { ...safe, env: { preview: { images: safe.images } } },
    { ...safe, previews: { images: { binding: "RESIZE" } } },
    { ...safe, images: { url_transformations: { enabled: true } } },
  ]) {
    await config(unsafe);
    assert.match(run().stderr, /disable Images bindings/);
  }
  await config(safe);
  for (const code of [
    'fetch("/cdn-cgi/image/width=320/example.webp")',
    'fetch("https://imagedelivery.net/example")',
    "fetch(url, { cf: { image: { width: 320 } } })",
    'env["IMAGES"].input(source)',
  ]) {
    await writeFile(join(dir, "src/runtime.mjs"), code);
    assert.match(run().stderr, /Cloudflare transformation is not allowed/);
  }
});
