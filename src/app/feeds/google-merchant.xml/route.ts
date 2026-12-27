import { cacheCatalogQuery } from "@/lib/catalog/catalog-cache";
import { logger } from "@/lib/logger";
import { readGoogleMerchantCatalog } from "@/lib/merchant/google-catalog";
import { buildGoogleMerchantRss } from "@/lib/merchant/google-rss";

const readFeed = cacheCatalogQuery(
  "google-merchant-rss-v2",
  async () => {
    const { xml, etag } = buildGoogleMerchantRss(await readGoogleMerchantCatalog());
    // The complete XML exceeds Next.js's 2 MB limit for an individual Data Cache entry.
    const gzip = new Blob([xml]).stream().pipeThrough(new CompressionStream("gzip"));
    const bytes = await new Response(gzip).arrayBuffer();
    return { etag, gzipBase64: Buffer.from(bytes).toString("base64") };
  },
  300
);

export async function GET(request: Request) {
  try {
    const { gzipBase64, etag } = await readFeed();
    const headers = {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=0, s-maxage=60",
      "Content-Language": "es-PE",
      ETag: etag,
    };
    const validators = request.headers.get("If-None-Match")?.split(",") ?? [];
    if (validators.some((tag) => ["*", etag, "W/" + etag].includes(tag.trim()))) {
      return new Response(null, { status: 304, headers });
    }
    const compressed = new Blob([Buffer.from(gzipBase64, "base64")]);
    const xml = compressed.stream().pipeThrough(new DecompressionStream("gzip"));
    return new Response(xml, { headers });
  } catch {
    logger.error({ event: "google_merchant_feed_unavailable" });
    return new Response("El catálogo no está disponible temporalmente.", {
      status: 503,
      headers: { "Cache-Control": "no-store", "Retry-After": "300" },
    });
  }
}
