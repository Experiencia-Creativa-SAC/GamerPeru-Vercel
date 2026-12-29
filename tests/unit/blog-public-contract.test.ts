import { describe, expect, it } from "vitest";
import { blogListPath, parseBlogPage, parseBlogSearch } from "@/lib/blog/paths";
import { blogArticleJsonLd, blogMetadata } from "@/lib/blog/seo";
import { serializeJsonLd } from "@/lib/catalog/pdp-seo";

describe("blog público", () => {
  it("acota paginación y términos, rechaza repeticiones y conserva acentos", () => {
    expect(parseBlogSearch("  configuración   FPS  ")).toBe("configuración FPS");
    for (const value of ["", "xx", "x--x", "x".repeat(81), "a\nbcd", ["mouse", "otro"]])
      expect(parseBlogSearch(value)).toBeNull();
    for (const value of ["0", "01", "201", "1e2", "2.0", " 2", ["2"]])
      expect(parseBlogPage(value)).toBeNull();
    expect(parseBlogPage("20", 20)).toBe(20);
    expect(parseBlogPage("21", 20)).toBeNull();
    expect(blogListPath("reviews")).toBe("/blog/categoria/reviews");
    expect(blogListPath("reviews", 2)).toBe("/blog/categoria/reviews/pagina/2");
  });

  it("genera canonical, noindex y JSON-LD coherentes con el contenido visible", () => {
    const metadata = blogMetadata({
      title: "Buscar en el blog",
      description: "Encuentra artículos",
      path: "/blog/buscar",
      index: false,
    });
    expect(metadata.alternates?.canonical).toBe("https://gamerperu.com/blog/buscar");
    expect(metadata.robots).toEqual({ index: false, follow: true });

    const graph = blogArticleJsonLd(
      {
        title: "Probar </script>",
        summary: "Resumen público",
        slug: "probar-mouse",
        category: "reviews",
        authorName: "Gamer Perú",
        authorUrl: null,
        firstPublishedAt: "2026-12-01T12:00:00Z",
        updatedAt: "2026-12-17T12:00:00Z",
      },
      "https://cdn.gamerperu.com/library/images/mouse.webp"
    );
    expect(graph["@graph"][0]).toMatchObject({
      "@type": "BlogPosting",
      url: "https://gamerperu.com/blog/probar-mouse",
      headline: "Probar </script>",
      datePublished: "2026-12-01T12:00:00Z",
      dateModified: "2026-12-17T12:00:00Z",
      image: ["https://cdn.gamerperu.com/library/images/mouse.webp"],
      author: { "@type": "Organization", name: "Gamer Perú" },
    });
    expect(graph["@graph"][1]).toMatchObject({
      "@type": "BreadcrumbList",
      itemListElement: expect.arrayContaining([
        expect.objectContaining({
          position: 3,
          item: "https://gamerperu.com/blog/categoria/reviews",
        }),
      ]),
    });
    expect(serializeJsonLd(graph)).not.toContain("</script>");
  });
});
