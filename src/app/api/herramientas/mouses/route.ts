import { getMouseCatalog } from "@/lib/mouse-recommender/catalog";
import {
  isFreshMouseSnapshot,
  MOUSE_CATALOG_REFRESH_RETRY_SECONDS,
} from "@/lib/mouse-recommender/model";
import { logger } from "@/lib/logger";

const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };

function unavailable(retryAfterSeconds: number) {
  return Response.json(
    { error: "La disponibilidad no se pudo comprobar." },
    { status: 503, headers: { ...headers, "Retry-After": String(retryAfterSeconds) } }
  );
}

export async function GET(request: Request) {
  if (new URL(request.url).search) {
    return Response.json({ error: "No se admiten parámetros." }, { status: 400, headers });
  }
  try {
    const snapshot = await getMouseCatalog();
    if (isFreshMouseSnapshot(snapshot.readAt)) return Response.json(snapshot, { headers });
    // A stale cache hit starts revalidation in the background. Keep expired offers off the wire.
    return unavailable(MOUSE_CATALOG_REFRESH_RETRY_SECONDS);
  } catch {
    logger.warn({ event: "mouse_recommender_catalog_unavailable" });
    return unavailable(10);
  }
}
