import { isCatalogPhotoKey } from "@/lib/media/static-image-loader";
import { normalizePublicCdnBase } from "@/lib/media/legacy-image-request";

// Compatibility for cached HTML only. New pages point to verified public R2 objects directly.
export async function GET(
  _request: Request,
  context: { params: Promise<{ width: string; key: string[] }> }
) {
  const { width, key } = await context.params;
  const name = key.join("/");
  const base = normalizePublicCdnBase(process.env.NEXT_PUBLIC_CDN_URL ?? "");
  if (!base || !["320", "768", "full"].includes(width) || !isCatalogPhotoKey(name)) {
    return new Response(null, { status: 404 });
  }
  const original = `${base}/${name}`;
  const fallback = () =>
    new Response(null, {
      status: 307,
      headers: { Location: original, "Cache-Control": "public, max-age=60" },
    });
  try {
    const photo = await fetch(`${base}/responsive/v1/${width}/${name}.webp`, {
      redirect: "manual",
    });
    if (!photo.ok || photo.headers.get("content-type")?.split(";")[0] !== "image/webp") {
      await photo.body?.cancel();
      return fallback();
    }
    const headers = new Headers({
      "Content-Type": "image/webp",
      "Cache-Control": "public, max-age=31536000, immutable",
    });
    for (const header of ["etag", "content-length", "last-modified"]) {
      const value = photo.headers.get(header);
      if (value) headers.set(header, value);
    }
    return new Response(photo.body, { headers });
  } catch {
    return fallback();
  }
}
