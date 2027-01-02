import test from "node:test";
import assert from "node:assert/strict";
import { actionMap, consultationPost } from "../../scripts/support/consultation-actions.mjs";

const origin = "https://gamerperu.com";
const list = "/admin/consultas",
  detail = list + "/351a25dc-136b-4dd2-8c61-e01196021a66";
const names = ["searchInbox", "manageInquiry", "addNote", "queueReply", "testTelegram"];
const ids = names.map((_, i) => i.toString().repeat(42));
const manifest = {
  node: Object.fromEntries(
    names.map((exportedName, i) => [
      ids[i],
      {
        exportedName,
        filename: "src/lib/support/admin.ts",
        workers: {
          "app/admin/(protected)/consultas/page": {},
          "app/admin/(protected)/consultas/[id]/page": {},
        },
      },
    ])
  ),
};
const allowed = actionMap(manifest);
function submit(path, id, from = origin) {
  return consultationPost(
    new Request(origin + path, {
      method: "POST",
      headers: {
        "next-action": id,
        origin: from,
        cookie: "qa=1",
        "content-type": "text/plain",
        "x-forwarded-host": "example.invalid",
      },
      body: "qa",
    }),
    allowed
  );
}
test("La compilación identifica exclusivamente las tres acciones aprobadas", () => {
  assert.deepEqual(allowed, { list: [ids[0]], detail: [ids[1], ids[2]] });
  assert.throws(() => actionMap({ node: {} }));
});
test("Conserva cuerpo y sesión para las acciones de su propia ruta", async () => {
  for (const [path, id] of [
    [list, ids[0]],
    [detail, ids[1]],
    [detail, ids[2]],
  ]) {
    const r = submit(path, id);
    assert(r instanceof Request);
    assert.equal(await r.text(), "qa");
    assert.equal(r.headers.get("cookie"), "qa=1");
    assert.equal(r.headers.get("host"), "gamerperu.com");
    assert.equal(r.headers.get("x-forwarded-host"), null);
  }
});
test("Rechaza otras acciones, rutas y orígenes", () => {
  for (const [path, id, from] of [
    [list, ids[2]],
    [detail, ids[0]],
    [detail, ids[3]],
    [list, ids[4]],
    ["/admin/inventario", ids[0]],
    [list, ids[0], "https://example.invalid"],
  ]) {
    assert.equal(submit(path, id, from).status, 403);
  }
});
