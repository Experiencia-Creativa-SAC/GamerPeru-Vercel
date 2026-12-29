import { getMouseCatalog } from "@/lib/mouse-recommender/catalog";
import { isFreshMouseSnapshot } from "@/lib/mouse-recommender/model";
import { logger } from "@/lib/logger";

const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };

export async function GET(request: Request) {
  if (new URL(request.url).search) {
    return Response.json({ error: "No se admiten parámetros." }, { status: 400, headers });
  }
  try {
    const snapshot = await getMouseCatalog();
    if (isFreshMouseSnapshot(snapshot.readAt)) return Response.json(snapshot, { headers });
  } catch {
    logger.warn({ event: "mouse_recommender_catalog_unavailable" });
  }
  return Response.json(
    { error: "La disponibilidad no se pudo comprobar." },
    { status: 503, headers: { ...headers, "Retry-After": "10" } }
  );
}
