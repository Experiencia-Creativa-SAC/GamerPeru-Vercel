import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertImageSafeVersion,
  checkImageRelease,
} from "../../scripts/check-cloudflare-image-release.mjs";

const account = "a".repeat(32);
const version = "1a2b3c4d-e000-4000-8000-000000000000";
const commit = "b".repeat(40);
const candidate = {
  id: version,
  annotations: { "workers/tag": commit },
  resources: { bindings: [{ name: "ASSETS", type: "assets" }] },
};

test("a rollback requires the exact reviewed tag and rejects a historical Images binding", () => {
  assert.doesNotThrow(() => assertImageSafeVersion(candidate, version, commit));
  assert.throws(() => assertImageSafeVersion(candidate, version, "a".repeat(40)), /tag differs/);
  assert.throws(() => assertImageSafeVersion({ id: version }, version, commit), /binding list/);
  for (const binding of [{ name: "IMAGES" }, { name: "RESIZE", type: "images" }]) {
    assert.throws(
      () =>
        assertImageSafeVersion(
          { ...candidate, resources: { bindings: [binding] } },
          version,
          commit
        ),
      /prohibited/
    );
  }
});

test("fails closed until both URL settings and public version URLs are explicitly off", async () => {
  const get = async (path) => {
    if (path.includes("/versions/")) return candidate;
    if (path.startsWith("/zones?")) return [{ id: "zone-id", name: "gamerperu.com" }];
    if (path === "/zones/zone-id/settings/transformations") return { value: "off" };
    if (path.includes("/settings/transformations")) return { enabled: false };
    if (path.endsWith("/subdomain")) return { previews_enabled: false };
    assert.fail("Unexpected endpoint");
  };
  await checkImageRelease(get, account, version, commit);
  for (const [endpoint, value, error] of [
    ["/zones/zone-id/settings/transformations", { value: "on" }, /transformations off/],
    ["settings/transformations/workers", null, /transformations off/],
    ["/subdomain", { previews_enabled: true }, /version URLs/],
  ]) {
    await assert.rejects(
      checkImageRelease(
        (path) => (path.includes(endpoint) ? value : get(path)),
        account,
        version,
        commit
      ),
      error
    );
  }
});
