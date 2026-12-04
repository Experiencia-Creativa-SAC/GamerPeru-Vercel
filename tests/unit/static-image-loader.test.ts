import { afterEach, expect, it, vi } from "vitest";
import load from "@/lib/media/static-image-loader";
import { GET } from "@/app/fotos/[width]/[...key]/route";
import { legacyImageResponse, normalizePublicCdnBase } from "@/lib/media/legacy-image-request";
import { readImageIndex } from "@/lib/media/read-image-index";
import { photoId, photoLookupKey, responsivePhotoSrcSet } from "@/lib/media/public-image-variants";
import type { PhotoWidths } from "@/lib/media/public-image-variants";

vi.mock("server-only", () => ({}));

const base = "https://media.example.test";
const key = "catalog/suppliers/2026-10-26/photo.webp";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("passes through direct and fixture URLs without emitting legacy requests", () => {
  vi.stubEnv("NEXT_PUBLIC_CDN_URL", base);
  const src = base + "/" + key;
  expect(load({ src, width: 128 })).toBe(src);
  expect(load({ src, width: 640 })).toBe(src);
  expect(load({ src, width: 1920 })).toBe(src);
  expect(load({ src: "/media/demo.png", width: 128 })).toBe("/media/demo.png");
});

it("includes only known public candidates and uses actual widths", () => {
  const id = photoLookupKey(...photoId(key));
  const small = new Map<string, PhotoWidths>([[id, [180, 180, 0, 180]]]);
  expect(responsivePhotoSrcSet(base + "/" + key, small, base)).toBeUndefined();
  const large = new Map<string, PhotoWidths>([[id, [320, 768, 0, 1600]]]);
  expect(responsivePhotoSrcSet(base + "/" + key, large, base)).toBe(
    [
      base + "/responsive/v1/320/" + key + ".webp 320w",
      base + "/responsive/v1/768/" + key + ".webp 768w",
      base + "/" + key + " 1600w",
    ].join(", ")
  );
  expect(responsivePhotoSrcSet(base + "/" + key, new Map(), base)).toBeUndefined();
  expect(responsivePhotoSrcSet(base + "/payment-proofs/private.webp", large, base)).toBeUndefined();
  expect(responsivePhotoSrcSet("https://different.example/" + key, large, base)).toBeUndefined();
});

it("serves legacy public CDN images as static bytes without exposing upstream redirects", async () => {
  const oldBase = "https://media.gamerperu.com";
  const cdn = "https://cdn.gamerperu.com";
  expect(normalizePublicCdnBase(oldBase + "/")).toBe(cdn);
  const req = (source: string, method = "GET") =>
    new Request(
      "https://gamerperu.com/_next/image?" +
        new URLSearchParams({ url: source, w: "320", q: "75" }),
      { method, headers: { Cookie: "session=should-stay-local" } }
    );
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(new Response("webp", { headers: { "Content-Type": "image/webp" } }))
    .mockResolvedValueOnce(new Response(null, { headers: { "Content-Type": "image/webp" } }))
    .mockResolvedValueOnce(Response.redirect("https://different.example/photo.png"))
    .mockResolvedValueOnce(new Response("html", { headers: { "Content-Type": "text/html" } }));
  vi.stubGlobal("fetch", fetcher);

  const image = await legacyImageResponse(req(oldBase + "/" + key));
  expect(image?.status).toBe(200);
  expect(image?.headers.get("location")).toBeNull();
  expect(image?.headers.get("content-security-policy")).toContain("sandbox");
  expect(await image?.text()).toBe("webp");
  const head = await legacyImageResponse(req(cdn + "/" + key, "HEAD"));
  expect(head?.status).toBe(200);
  expect(head?.body).toBeNull();
  expect(
    fetcher.mock.calls
      .slice(0, 2)
      .map(([url, init]) => [url, init.method, init.redirect, init.headers])
  ).toEqual([
    [cdn + "/" + key, "GET", "manual", undefined],
    [cdn + "/" + key, "HEAD", "manual", undefined],
  ]);
  expect((await legacyImageResponse(req(cdn + "/" + key)))?.status).toBe(502);
  expect((await legacyImageResponse(req(cdn + "/" + key)))?.status).toBe(502);
  const local = await legacyImageResponse(req("/media/mega-menu/angulo-1.webp"));
  expect(local?.status).toBe(307);
  expect(local?.headers.get("location")).toBe("/media/mega-menu/angulo-1.webp");
  expect((await legacyImageResponse(req(cdn + "/payment-proofs/private.png")))?.status).toBe(400);
  expect((await legacyImageResponse(req("//other.example/photo.png")))?.status).toBe(400);
  expect((await legacyImageResponse(req(cdn + "/products/../private.png")))?.status).toBe(400);
  expect(fetcher).toHaveBeenCalledTimes(4);
});

it("loads the index on Workers compatibility dates that require manual redirects", async () => {
  const bytes = new Uint8Array(16).fill(1);
  const fetcher = vi.fn(async (_url, options) => {
    if (options.redirect !== "manual") throw new TypeError("Unsupported Workers redirect mode");
    return new Response(bytes, { headers: { "Content-Length": "16" } });
  });
  vi.stubGlobal("fetch", fetcher);
  expect(await readImageIndex("https://cdn.gamerperu.com")).toBe(
    Buffer.from(bytes).toString("base64")
  );
  fetcher.mockResolvedValueOnce(Response.redirect("https://different.example/index.bin"));
  expect(await readImageIndex("https://cdn.gamerperu.com")).toBe("");
});

it("serves WebP and recovers the original on a missing variant", async () => {
  vi.stubEnv("NEXT_PUBLIC_CDN_URL", base);
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(new Response("webp", { headers: { "Content-Type": "image/webp" } }))
    .mockResolvedValueOnce(new Response(null, { status: 404 }));
  vi.stubGlobal("fetch", fetcher);
  const ctx = { params: Promise.resolve({ width: "320", key: key.split("/") }) };
  const req = new Request("https://store.test/fotos");
  expect(await (await GET(req, ctx)).text()).toBe("webp");
  expect(fetcher.mock.calls[0]?.[1]?.redirect).toBe("manual");
  expect((await GET(req, ctx)).headers.get("location")).toBe(base + "/" + key);
  expect(
    (await GET(req, { params: Promise.resolve({ width: "320", key: ["..", "private.jpg"] }) }))
      .status
  ).toBe(404);
  expect(fetcher).toHaveBeenCalledTimes(2);
});
