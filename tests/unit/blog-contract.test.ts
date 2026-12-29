import { describe, expect, it } from "vitest";
import { blogDocumentSchema, blogSlugSchema } from "@/lib/blog/contract";

const doc = { title: "Guía", category: "guias-de-compra" };

describe("contenido editorial del blog", () => {
  it("preserva el espacio entre segmentos con formato y valida enlaces HTTPS", () => {
    const blocks = [
      {
        type: "paragraph",
        runs: [
          { text: "Ver " },
          { text: "catálogo", href: "/productos", strong: true },
          { text: " y documentación", href: "https://example.com/ficha" },
        ],
      },
    ];
    expect(blogDocumentSchema.parse({ ...doc, blocks }).blocks).toEqual(blocks);
    for (const href of [
      "javascript:alert(1)",
      "//example.com",
      "/\\example.com",
      "https://x@example.com",
    ]) {
      expect(
        blogDocumentSchema.safeParse({
          ...doc,
          blocks: [{ type: "paragraph", runs: [{ text: "Enlace", href }] }],
        }).success
      ).toBe(false);
    }
  });

  it("reserva las rutas del índice y comprueba los encabezados de las tablas", () => {
    expect(blogSlugSchema.safeParse("comparativa-mouses").success).toBe(true);
    for (const slug of ["buscar", "categoria", "a/b", "a?b"])
      expect(blogSlugSchema.safeParse(slug).success).toBe(false);
    expect(
      blogDocumentSchema.safeParse({
        ...doc,
        blocks: [{ type: "table", table: { headings: ["A", "B"], rows: [["1", "2", "3"]] } }],
      }).success
    ).toBe(false);
    expect(
      blogDocumentSchema.safeParse({
        ...doc,
        blocks: [{ type: "html", html: "<div>Prueba</div>" }],
      }).success
    ).toBe(false);
  });
});
