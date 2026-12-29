import { z } from "zod";
import { BLOG_CATEGORIES } from "./categories";

const uuid = z
  .string()
  .uuid()
  .transform((id) => id.toLowerCase());
const text = (max: number) => z.string().trim().min(1).max(max);

export const blogSlugSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .refine((slug) => slug !== "buscar" && slug !== "categoria", "Esta ruta está reservada.");

const publicHref = text(2048).refine((href) => {
  if (/[\s\\\u0000-\u001f\u007f]/.test(href)) return false;
  if (href.startsWith("/")) return !href.startsWith("//");
  if (!/^https:\/\//i.test(href)) return false;
  try {
    const url = new URL(href);
    return Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}, "Usa un enlace interno o una URL HTTPS válida.");

const image = z.object({ assetId: uuid, alt: text(255), caption: text(240).optional() }).strict();
const inline = z
  .object({
    text: z.string().min(1).max(4000),
    href: publicHref.optional(),
    strong: z.boolean().optional(),
    emphasis: z.boolean().optional(),
  })
  .strict();
const paragraph = z
  .array(inline)
  .min(1)
  .max(40)
  .refine((runs) => runs.some((run) => run.text.trim()), "El párrafo está vacío.");

const row = z.array(z.string().trim().max(320)).min(2).max(8);
const table = z.object({ headings: row, rows: z.array(row).min(1).max(30) }).strict();
const product = z.object({ productId: uuid, variantId: uuid.nullable().default(null) }).strict();
const comparisonModel = product.extend({ note: text(240).optional() });

const block = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("heading"),
      level: z.union([z.literal(2), z.literal(3)]),
      text: text(160),
    })
    .strict(),
  z.object({ type: z.literal("paragraph"), runs: paragraph }).strict(),
  z.object({ type: z.literal("image"), image }).strict(),
  z
    .object({
      type: z.literal("list"),
      ordered: z.boolean(),
      items: z.array(paragraph).min(1).max(24),
    })
    .strict(),
  z.object({ type: z.literal("table"), table }).strict(),
  z
    .object({
      type: z.literal("comparison"),
      title: text(120),
      models: z.array(comparisonModel).min(2).max(4),
      fields: z
        .array(z.string().regex(/^[a-z0-9_]{1,64}$/))
        .min(1)
        .max(12),
    })
    .strict(),
]);

export type BlogBlock = z.output<typeof block>;
export type BlogProductReference = z.output<typeof product>;

export const blogDocumentSchema = z
  .object({
    title: text(160),
    summary: z.string().trim().max(320).default(""),
    category: z.enum(BLOG_CATEGORIES),
    authorName: z.string().trim().max(120).default(""),
    authorUrl: publicHref.nullable().default(null),
    cover: image.nullable().default(null),
    seoTitle: text(160).nullable().default(null),
    seoDescription: text(320).nullable().default(null),
    featuredPosition: z.number().int().min(1).max(100).nullable().default(null),
    blocks: z.array(block).max(60).default([]),
    relatedProducts: z.array(product).max(12).default([]),
  })
  .strict()
  .superRefine((document, ctx) => {
    const { blocks, relatedProducts } = document;
    if (new TextEncoder().encode(JSON.stringify(document)).byteLength > 256 * 1024) {
      ctx.addIssue({
        code: "custom",
        path: ["blocks"],
        message: "El artículo supera el tamaño permitido.",
      });
    }
    if (
      new Set(relatedProducts.map(({ productId }) => productId)).size !== relatedProducts.length
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["relatedProducts"],
        message: "Hay productos repetidos.",
      });
    }
    blocks.forEach((item, index) => {
      if (
        item.type === "table" &&
        item.table.rows.some((line) => line.length !== item.table.headings.length)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["blocks", index],
          message: "Las filas deben coincidir con los encabezados.",
        });
      }
      if (item.type === "comparison") {
        const modelCount = new Set(
          item.models.map(({ productId, variantId }) => productId + ":" + (variantId ?? ""))
        ).size;
        if (modelCount !== item.models.length || new Set(item.fields).size !== item.fields.length) {
          ctx.addIssue({
            code: "custom",
            path: ["blocks", index],
            message: "Hay modelos o características repetidas.",
          });
        }
      }
    });
  });

export const blogMutationSchema = z
  .object({
    articleId: uuid,
    requestId: uuid,
    expectedVersion: z.number().int().min(0).max(2_147_483_646),
  })
  .strict();

export const saveBlogDraftSchema = blogMutationSchema.extend({
  slug: blogSlugSchema,
  document: blogDocumentSchema,
});

export type BlogDocument = z.output<typeof blogDocumentSchema>;
