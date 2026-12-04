import { afterEach, expect, it, vi } from "vitest";
import load from "@/lib/media/static-image-loader";
import { GET } from "@/app/fotos/[width]/[...key]/route";
import { legacyImageResponse, normalizePublicCdnBase } from "@/lib/media/legacy-image-request";
import { photoId, photoLookupKey, responsivePhotoSrcSet } from "@/lib/media/public-image-variants";
import type { PhotoWidths } from "@/lib/media/public-image-variants";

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

it("redirects legacy requests to safe static files and normalizes the old CDN host", () => {
  const oldBase = "https://media.gamerperu.com";
  const cdn = "https://cdn.gamerperu.com";
  expect(normalizePublicCdnBase(oldBase + "/")).toBe(cdn);
  const req = (source: string) =>
    new Request(
      "https://gamerperu.com/_next/image?" + new URLSearchParams({ url: source, w: "320", q: "75" })
    );
  expect(legacyImageResponse(req(oldBase + "/" + key))?.headers.get("location")).toBe(
    cdn + "/" + key
  );
  expect(legacyImageResponse(req("/media/mega-menu/angulo-1.webp"))?.headers.get("location")).toBe(
    "/media/mega-menu/angulo-1.webp"
  );
  expect(legacyImageResponse(req(cdn + "/payment-proofs/private.png"))?.status).toBe(400);
  expect(legacyImageResponse(req("//other.example/photo.png"))?.status).toBe(400);
  expect(legacyImageResponse(req(cdn + "/products/../private.png"))?.status).toBe(400);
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
  expect((await GET(req, ctx)).headers.get("location")).toBe(base + "/" + key);
  expect(
    (await GET(req, { params: Promise.resolve({ width: "320", key: ["..", "private.jpg"] }) }))
      .status
  ).toBe(404);
  expect(fetcher).toHaveBeenCalledTimes(2);
});
