import { afterEach, expect, it, vi } from "vitest";
import load from "@/lib/media/static-image-loader";
import { GET } from "@/app/fotos/[width]/[...key]/route";

const base = "https://media.example.test";
const key = "catalog/suppliers/2026-10-26/photo.webp";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("uses prepared sizes, original resolution and direct fixture URLs", () => {
  vi.stubEnv("NEXT_PUBLIC_CDN_URL", base);
  const src = base + "/" + key;
  expect(load({ src, width: 128 })).toBe("/fotos/320/" + key);
  expect(load({ src, width: 640 })).toBe("/fotos/768/" + key);
  expect(load({ src, width: 1920 })).toBe(src);
  expect(load({ src: "/media/demo.png", width: 128 })).toBe("/media/demo.png");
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
