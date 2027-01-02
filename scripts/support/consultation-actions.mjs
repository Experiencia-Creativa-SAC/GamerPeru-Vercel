const list = "/admin/consultas";
const detail = /^\/admin\/consultas\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const origin = "https://gamerperu.com";

export function actionScope(path) {
  const normalized = path.replace(/\/$/, "");
  if (normalized === list) return "list";
  if (detail.test(normalized)) return "detail";
  return null;
}

export function actionMap(manifest) {
  const rules = { searchInbox: "list", manageInquiry: "detail", addNote: "detail" };
  const ids = { list: [], detail: [] };
  for (const [name, scope] of Object.entries(rules)) {
    const page = "app/admin/(protected)/consultas/" + (scope === "detail" ? "[id]/" : "") + "page";
    const matches = Object.entries(manifest.node).filter(
      ([, entry]) =>
        entry.filename === "src/lib/support/admin.ts" &&
        entry.exportedName === name &&
        Object.hasOwn(entry.workers, page)
    );
    if (matches.length !== 1 || !/^[a-f0-9]{40,64}$/.test(matches[0][0])) {
      throw new Error("No se pudo identificar la acción " + name);
    }
    ids[scope].push(matches[0][0]);
  }
  return ids;
}

export function consultationPost(request, ids) {
  const url = new URL(request.url);
  const scope = actionScope(url.pathname);
  const action = request.headers.get("next-action");
  if (
    request.method !== "POST" ||
    url.origin !== origin ||
    !scope ||
    request.headers.get("origin") !== origin ||
    !ids[scope].includes(action)
  ) {
    return new Response(null, { status: 403, headers: { "Cache-Control": "private, no-store" } });
  }
  const headers = new Headers({ host: url.host });
  for (const key of [
    "cookie",
    "accept",
    "accept-language",
    "rsc",
    "next-router-state-tree",
    "content-type",
    "origin",
    "next-action",
  ]) {
    if (request.headers.has(key)) headers.set(key, request.headers.get(key));
  }
  return new Request(url, {
    method: "POST",
    headers,
    body: request.body,
    redirect: "error",
    duplex: "half",
  });
}
