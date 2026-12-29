import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/herramientas/mouses/route";
import { getMouseCatalog } from "@/lib/mouse-recommender/catalog";
import { MOUSE_CATALOG_MAX_AGE_SECONDS } from "@/lib/mouse-recommender/model";

vi.mock("@/lib/mouse-recommender/catalog", () => ({ getMouseCatalog: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn() } }));

const readCatalog = vi.mocked(getMouseCatalog);
const request = new Request("https://gamerperu.com/api/herramientas/mouses");

describe("recommender catalog endpoint", () => {
  beforeEach(() => {
    readCatalog.mockReset();
  });

  it("returns only a fresh snapshot", async () => {
    const snapshot = { readAt: Date.now(), offers: [] };
    readCatalog.mockResolvedValue(snapshot);
    const response = await GET(request);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual(snapshot);
  });

  it("asks for a short retry during revalidation without exposing expired offers", async () => {
    readCatalog.mockResolvedValue({
      readAt: Date.now() - MOUSE_CATALOG_MAX_AGE_SECONDS * 1000,
      offers: [],
    });
    const response = await GET(request);
    expect(response.status).toBe(503);
    expect(response.headers.get("Retry-After")).toBe("2");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ error: "La disponibilidad no se pudo comprobar." });
    expect(readCatalog).toHaveBeenCalledTimes(1);
  });

  it("keeps the longer backoff when the reader fails", async () => {
    readCatalog.mockRejectedValue(new Error("storage temporarily unavailable"));
    const response = await GET(request);
    expect(response.status).toBe(503);
    expect(response.headers.get("Retry-After")).toBe("10");
  });
});
