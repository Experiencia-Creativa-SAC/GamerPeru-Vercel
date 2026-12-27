import { cacheCatalogQuery } from "@/lib/catalog/catalog-cache";
import { logger } from "@/lib/logger";
import { readGoogleMerchantCatalog } from "@/lib/merchant/google-catalog";
import { buildGoogleMerchantRss } from "@/lib/merchant/google-rss";

const readFeed = cacheCatalogQuery(
  "google-merchant-rss-v1",
  async () => buildGoogleMerchantRss(await readGoogleMerchantCatalog()),
  300
);

export async function GET(request: Request) {
  try {
    const { xml, etag } = await readFeed();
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
    return new Response(xml, { headers });
  } catch {
    logger.error({ event: "google_merchant_feed_unavailable" });
    return new Response("El catálogo no está disponible temporalmente.", {
      status: 503,
      headers: { "Cache-Control": "no-store", "Retry-After": "300" },
    });
  }
}
