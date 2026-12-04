import { PRODUCTION_MEDIA_ORIGIN } from "./public-image-variants";

const assetPath = /^\/(?:[\w-]+\/)+[\w.-]+\.(?:webp|png|jpe?g|gif|avif|ico|svg)$/i;
const localAsset = /^\/(?:media|images|_next\/static\/media)\//;
const cdnAsset = /^\/(?:catalog|products|home|reviews\/photos|responsive\/v1)\//;
const publicImageType =
  /^image\/(?:webp|png|jpeg|gif|avif|(?:x-icon|vnd\.microsoft\.icon)|svg\+xml)$/i;
const oldHost = "https://media.gamerperu.com";

export function normalizePublicCdnBase(value: string): string {
  const base = value.trim().replace(/\/+$/, "");
  return base === oldHost ? PRODUCTION_MEDIA_ORIGIN : base;
}

export function legacyImageResponse(request: Request): Response | Promise<Response> | undefined {
  const url = new URL(request.url);
  if (url.pathname !== "/_next/image" && url.pathname !== "/_next/image/") return;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  const source = url.searchParams.get("url");
  const width = url.searchParams.get("w") ?? "";
  const quality = url.searchParams.get("q") ?? "";
  if (
    !source ||
    !/^[1-9]\d{0,4}$/.test(width) ||
    !/^(?:[1-9]\d?|100)$/.test(quality) ||
    ["url", "w", "q"].some((key) => url.searchParams.getAll(key).length !== 1)
  ) {
    return new Response("Invalid legacy image parameters", { status: 400 });
  }
  const origin = [PRODUCTION_MEDIA_ORIGIN, oldHost].find((host) => source.startsWith(host + "/"));
  const path = origin ? source.slice(origin.length) : source;
  if (!assetPath.test(path) || !(origin ? cdnAsset : localAsset).test(path)) {
    return new Response("Invalid legacy image source", { status: 400 });
  }
  if (origin) return servePublicImage(path, request.method);
  return new Response(null, {
    status: 307,
    headers: {
      Location: path,
      "Cache-Control": "public, max-age=3600",
    },
  });
}

async function servePublicImage(path: string, method: string): Promise<Response> {
  // The edge can block a cross-origin Location that repeats the request's url parameter.
  // Stream the allowed public object unchanged and never forward client credentials or follow redirects.
  try {
    const image = await fetch(PRODUCTION_MEDIA_ORIGIN + path, {
      method,
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
    });
    const type = image.headers.get("Content-Type")?.split(";")[0]?.trim();
    if (image.status !== 200 || !type || !publicImageType.test(type)) {
      await image.body?.cancel();
      return new Response(null, { status: image.status === 404 ? 404 : 502 });
    }
    return new Response(image.body, {
      headers: {
        "Cache-Control": "public, max-age=3600",
        "Content-Type": type,
        "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response(null, { status: 502 });
  }
}
