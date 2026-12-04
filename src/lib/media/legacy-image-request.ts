import { PRODUCTION_MEDIA_ORIGIN } from "./public-image-variants";

const assetPath = /^\/(?:[\w-]+\/)+[\w.-]+\.(?:webp|png|jpe?g|gif|avif|ico|svg)$/i;
const localAsset = /^\/(?:media|images|_next\/static\/media)\//;
const cdnAsset = /^\/(?:catalog|products|home|reviews\/photos|responsive\/v1)\//;
const oldHost = "https://media.gamerperu.com";

export function normalizePublicCdnBase(value: string): string {
  const base = value.trim().replace(/\/+$/, "");
  return base === oldHost ? PRODUCTION_MEDIA_ORIGIN : base;
}

export function legacyImageResponse(request: Request): Response | undefined {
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
  return new Response(null, {
    status: 307,
    headers: {
      Location: origin ? PRODUCTION_MEDIA_ORIGIN + path : path,
      "Cache-Control": "public, max-age=3600",
    },
  });
}
