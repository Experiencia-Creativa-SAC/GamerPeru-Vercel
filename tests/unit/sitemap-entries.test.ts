import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildSitemap } from "@/lib/seo/sitemap-entries";

const mocks = vi.hoisted(() => ({
  readBlog: vi.fn(),
  select: vi.fn(),
  warn: vi.fn(),
}));

vi.mock("@/db", () => ({ db: { select: mocks.select } }));
vi.mock("@/lib/blog/sitemap", () => ({ readBlogSitemap: mocks.readBlog }));
vi.mock("@/lib/catalog/catalog-cache", () => ({
  cacheCatalogQuery: (_key: string, read: () => unknown) => read,
}));
vi.mock("@/lib/catalog/resolve-reader-mode", () => ({
  resolveCatalogReaderMode: () => "postgres",
}));
vi.mock("@/lib/logger", () => ({ logger: { warn: mocks.warn } }));

const modified = "2026-12-01T12:00:00.000Z";
const commercialPaths = ["/categorias/mouses", "/marcas/atk", "/productos/modelo"];

beforeEach(() => {
  vi.resetAllMocks();
  for (const slug of ["mouses", "atk", "modelo"]) {
    const query = {
      from: () => query,
      innerJoin: () => query,
      where: async () => [{ slug, updatedAt: modified }],
    };
    mocks.select.mockReturnValueOnce(query);
  }
});

describe("sitemap comercial y editorial", () => {
  it("incluye una sola URL canónica para la política de envíos", async () => {
    mocks.readBlog.mockResolvedValueOnce([]);

    const sitemap = await buildSitemap();

    expect(sitemap.filter(({ url }) => url.endsWith("/legal/envios"))).toEqual([
      { url: "https://gamerperu.com/legal/envios" },
    ]);
  });

  it("conserva todas las entradas comerciales si falla el lector editorial", async () => {
    mocks.readBlog.mockRejectedValueOnce(new Error("PostgreSQL no pudo leer el blog"));

    const sitemap = await buildSitemap();

    expect(sitemap).toEqual(
      expect.arrayContaining([
        { url: "https://gamerperu.com/productos" },
        ...commercialPaths.map((path) => ({
          url: "https://gamerperu.com" + path,
          lastModified: new Date(modified),
        })),
      ])
    );
    expect(sitemap.some(({ url }) => url.includes("/blog"))).toBe(false);
    expect(mocks.warn).toHaveBeenCalledWith({ event: "blog_sitemap_reader_failed" });
  });

  it("añade las publicaciones cuando el lector se recupera", async () => {
    mocks.readBlog.mockResolvedValueOnce([{ slug: "guia-de-mouses", updatedAt: modified }]);

    expect(await buildSitemap()).toContainEqual({
      url: "https://gamerperu.com/blog/guia-de-mouses",
      lastModified: new Date(modified),
    });
    expect(mocks.warn).not.toHaveBeenCalled();
  });
});
