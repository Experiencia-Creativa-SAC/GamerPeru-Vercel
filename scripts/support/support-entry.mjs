import application from "./.open-next/worker.js";

import ids from "./consultation-action-ids.json";
import { consultationPost } from "./consultation-actions.mjs";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.origin === "https://gamerperu.com" && url.pathname === "/api/admin/support-pending") {
      const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };
      if (request.method !== "GET")
        return new Response(null, { status: 405, headers: { ...headers, Allow: "GET" } });
      const cookie = request.headers.get("cookie");
      const response = await application.fetch(
        new Request(url.origin + url.pathname, {
          headers: cookie ? { cookie } : {},
          redirect: "error",
        }),
        env,
        ctx
      );
      const result = new Response(response.body, response);
      for (const [name, value] of Object.entries(headers)) result.headers.set(name, value);
      return result;
    }
    if (
      url.origin === "https://gamerperu.com" &&
      /^\/admin\/consultas(?:\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})?\/?$/i.test(
        url.pathname
      )
    ) {
      if (request.method === "POST") {
        const next = consultationPost(request, ids);
        if (next instanceof Response) return next;
        const result = await application.fetch(next, env, ctx);
        const out = new Response(result.body, result);
        out.headers.set("Cache-Control", "private, no-store");
        out.headers.set("X-Robots-Tag", "noindex, nofollow");
        return out;
      }
      if (!["GET", "HEAD"].includes(request.method))
        return new Response(null, { status: 405, headers: { Allow: "GET, HEAD, POST" } });
      const headers = new Headers();
      for (const key of [
        "cookie",
        "accept",
        "accept-language",
        "rsc",
        "next-router-state-tree",
        "next-router-prefetch",
      ]) {
        if (request.headers.has(key)) headers.set(key, request.headers.get(key));
      }
      const result = await application.fetch(
        new Request(url, { method: request.method, headers }),
        env,
        ctx
      );
      const out = new Response(result.body, result);
      out.headers.set("Cache-Control", "private, no-store");
      out.headers.set("X-Robots-Tag", "noindex, nofollow");
      return out;
    }
    if (
      url.origin === "https://gamerperu.com" &&
      url.pathname.startsWith("/_next/static/") &&
      ["GET", "HEAD"].includes(request.method)
    ) {
      return env.ADMIN_ASSETS.fetch(request);
    }

    if (url.origin !== "https://gamerperu.com" || url.pathname !== "/api/inngest/support") {
      return new Response(null, { status: 404 });
    }
    if (!["GET", "PUT", "POST"].includes(request.method)) {
      return new Response(null, { status: 405 });
    }
    if (!request.headers.get("x-inngest-signature")) {
      return new Response(null, { status: 401, headers: { "Cache-Control": "no-store" } });
    }
    const headers = new Headers();
    for (const [key, value] of request.headers) {
      if (key.startsWith("x-inngest-") || key === "content-type") headers.set(key, value);
    }
    const response = await application.fetch(
      new Request(url, {
        method: request.method,
        headers,
        body: request.body,
        redirect: "error",
      }),
      env,
      ctx
    );
    if (request.method === "GET" && response.ok) {
      const info = await response
        .clone()
        .json()
        .catch(() => null);
      if (info?.authentication_succeeded !== true) return new Response(null, { status: 401 });
    }
    return response;
  },
};
