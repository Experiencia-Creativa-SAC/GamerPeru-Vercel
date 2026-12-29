import "server-only";
import { createHash } from "node:crypto";
import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  auditEvents,
  blogArticleRevisions,
  blogArticles,
  blogRevisionProducts,
  mediaAssets,
  products,
  productVariants,
} from "@/db/schema";
import { ALLOWED_IMAGE_MIME_TYPES } from "@/lib/admin/catalog/publish-readiness";
import { reusableLibraryAsset } from "@/lib/admin/media/references";
import { requirePermission } from "@/lib/auth/rbac";
import { revalidateBlogPublication } from "./cache";
import { BLOG_CATEGORIES } from "./categories";
import { blogMutationSchema, blogSlugSchema, saveBlogDraftSchema } from "./contract";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Article = typeof blogArticles.$inferSelect;
type DraftInput = z.output<typeof saveBlogDraftSchema>;
type MutationInput = z.output<typeof blogMutationSchema>;
type Operation =
  | { action: "blog:draft:save"; input: DraftInput }
  | { action: "blog:publish" | "blog:archive"; input: MutationInput };

const outcomeSchema = z.object({
  articleId: z.string().uuid(),
  slug: blogSlugSchema,
  status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]),
  version: z.number().int().positive(),
  draftRevisionId: z.string().uuid().nullable(),
  publishedRevisionId: z.string().uuid().nullable(),
  invalidateCategories: z.array(z.enum(BLOG_CATEGORIES)).max(2),
});
const auditSchema = z.object({ fingerprint: z.string(), result: outcomeSchema });
type Outcome = z.output<typeof outcomeSchema>;

export class BlogEditorialError extends Error {
  constructor(
    readonly code:
      | "NOT_FOUND"
      | "STALE_WRITE"
      | "SLUG_IN_USE"
      | "SLUG_LOCKED"
      | "ARCHIVED"
      | "INVALID_REFERENCE"
      | "NOT_PUBLISHABLE"
      | "REQUEST_CONFLICT",
    message: string
  ) {
    super(message);
    this.name = "BlogEditorialError";
  }
}

async function storeRevision(
  tx: Transaction,
  article: Article,
  input: DraftInput,
  actorId: string
) {
  const { cover, relatedProducts, ...revision } = input.document;
  const images = revision.blocks.flatMap((block) =>
    block.type === "image" ? [block.image.assetId] : []
  );
  const assetIds = [...new Set(cover ? [...images, cover.assetId] : images)];
  if (assetIds.length) {
    const available = await tx
      .select({ id: mediaAssets.id })
      .from(mediaAssets)
      .where(
        and(
          inArray(mediaAssets.id, assetIds),
          reusableLibraryAsset,
          eq(mediaAssets.mediaType, "IMAGE"),
          inArray(mediaAssets.mimeType, ALLOWED_IMAGE_MIME_TYPES)
        )
      )
      .orderBy(asc(mediaAssets.id))
      .for("share", { of: mediaAssets });
    if (available.length !== assetIds.length) {
      throw new BlogEditorialError(
        "INVALID_REFERENCE",
        "Una imagen ya no está disponible en Multimedia."
      );
    }
  }

  const references = [
    ...relatedProducts.map((item) => ({ ...item, placement: "RELATED" as const })),
    ...revision.blocks.flatMap((block) =>
      block.type === "comparison"
        ? block.models.map(({ productId, variantId }) => ({
            productId,
            variantId,
            placement: "COMPARISON" as const,
          }))
        : []
    ),
  ];
  if (references.length) {
    const productIds = [...new Set(references.map(({ productId }) => productId))];
    const knownProducts = await tx
      .select({ id: products.id })
      .from(products)
      .where(inArray(products.id, productIds))
      .orderBy(asc(products.id))
      .for("key share");
    if (knownProducts.length !== productIds.length) {
      throw new BlogEditorialError(
        "INVALID_REFERENCE",
        "Uno de los productos del artículo ya no existe."
      );
    }
    const variantIds = [
      ...new Set(references.flatMap(({ variantId }) => (variantId ? [variantId] : []))),
    ];
    if (variantIds.length) {
      const variants = await tx
        .select({ id: productVariants.id, owner: productVariants.productId })
        .from(productVariants)
        .where(inArray(productVariants.id, variantIds))
        .orderBy(asc(productVariants.id))
        .for("share");
      const owners = new Map(variants.map(({ id, owner }) => [id, owner]));
      if (
        references.some(
          ({ productId, variantId }) => variantId && owners.get(variantId) !== productId
        )
      ) {
        throw new BlogEditorialError(
          "INVALID_REFERENCE",
          "Una variante no pertenece al producto seleccionado."
        );
      }
    }
  }

  const [saved] = await tx
    .insert(blogArticleRevisions)
    .values({
      ...revision,
      articleId: article.id,
      revisionNumber: article.version + 1,
      createdBy: actorId,
      coverMediaId: cover?.assetId ?? null,
      coverAlt: cover?.alt ?? null,
      coverCaption: cover?.caption ?? null,
    })
    .returning({ id: blogArticleRevisions.id });
  if (!saved) throw new Error("No se pudo guardar la revisión del blog.");
  if (references.length) {
    await tx
      .insert(blogRevisionProducts)
      .values(
        references.map((reference, position) => ({ ...reference, revisionId: saved.id, position }))
      );
  }
  return saved.id;
}

async function changeArticle(
  tx: Transaction,
  article: Article,
  operation: Operation,
  actorId: string
) {
  const nextVersion = article.version + 1;
  if (operation.action === "blog:draft:save") {
    const { input } = operation;
    if (article.firstPublishedAt && article.slug !== input.slug) {
      throw new BlogEditorialError(
        "SLUG_LOCKED",
        "El slug de un artículo publicado es permanente."
      );
    }
    const draftRevisionId = await storeRevision(tx, article, input, actorId);
    return { slug: input.slug, draftRevisionId, version: nextVersion, categories: [] };
  }

  const [previous] = article.publishedRevisionId
    ? await tx
        .select({ category: blogArticleRevisions.category })
        .from(blogArticleRevisions)
        .where(eq(blogArticleRevisions.id, article.publishedRevisionId))
    : [];
  const categories = previous ? [previous.category] : [];
  if (operation.action === "blog:archive") {
    const now = new Date();
    return { status: "ARCHIVED" as const, archivedAt: now, version: nextVersion, categories };
  }

  const [draft] = article.draftRevisionId
    ? await tx
        .select()
        .from(blogArticleRevisions)
        .where(eq(blogArticleRevisions.id, article.draftRevisionId))
    : [];
  if (
    !draft ||
    draft.publishedAt ||
    !draft.summary ||
    !draft.authorName ||
    !draft.blocks.some((block) => block.type === "paragraph" || block.type === "list")
  ) {
    throw new BlogEditorialError(
      "NOT_PUBLISHABLE",
      "Completa el resumen, el autor y el texto antes de publicar."
    );
  }

  const now = new Date();
  await tx
    .update(blogArticleRevisions)
    .set({ publishedAt: now })
    .where(eq(blogArticleRevisions.id, draft.id));
  return {
    status: "PUBLISHED" as const,
    version: nextVersion,
    draftRevisionId: null,
    publishedRevisionId: draft.id,
    firstPublishedAt: article.firstPublishedAt ?? now,
    categories: [...new Set([...categories, draft.category])],
  };
}

async function mutateBlog(operation: Operation, actorId: string): Promise<Outcome> {
  const { action, input } = operation;
  const fingerprint = createHash("sha256").update(JSON.stringify(input)).digest("hex");
  try {
    return await db.transaction(async (tx) => {
      if (operation.action === "blog:draft:save" && input.expectedVersion === 0) {
        await tx
          .insert(blogArticles)
          .values({ id: input.articleId, slug: operation.input.slug })
          .onConflictDoNothing({ target: blogArticles.id });
      }
      const [article] = await tx
        .select()
        .from(blogArticles)
        .where(eq(blogArticles.id, input.articleId))
        .for("update");
      if (!article) throw new BlogEditorialError("NOT_FOUND", "El artículo ya no existe.");

      // The article lock serializes both the mutation and its audit replay.
      const [prior] = await tx
        .select({ action: auditEvents.action, metadata: auditEvents.metadata })
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.targetType, "blog_article"),
            eq(auditEvents.targetId, article.id),
            eq(auditEvents.actorId, actorId),
            eq(auditEvents.requestId, input.requestId)
          )
        );
      if (prior) {
        const { result, fingerprint: savedFingerprint } = auditSchema.parse(prior.metadata);
        if (
          prior.action !== action ||
          savedFingerprint !== fingerprint ||
          result.articleId !== article.id
        ) {
          throw new BlogEditorialError(
            "REQUEST_CONFLICT",
            "El identificador ya pertenece a otra operación."
          );
        }
        return result;
      }
      if (article.version !== input.expectedVersion) {
        throw new BlogEditorialError(
          "STALE_WRITE",
          "El artículo cambió. Vuelve a cargar la revisión actual."
        );
      }
      if (article.status === "ARCHIVED") {
        throw new BlogEditorialError("ARCHIVED", "El artículo está archivado.");
      }

      const { categories, ...values } = await changeArticle(tx, article, operation, actorId);
      const [updated] = await tx
        .update(blogArticles)
        .set(values)
        .where(eq(blogArticles.id, article.id))
        .returning();
      if (!updated) throw new Error("No se pudo guardar el estado del artículo.");
      const result: Outcome = {
        articleId: updated.id,
        slug: updated.slug,
        status: updated.status,
        version: updated.version,
        draftRevisionId: updated.draftRevisionId,
        publishedRevisionId: updated.publishedRevisionId,
        invalidateCategories: categories,
      };
      await tx.insert(auditEvents).values({
        actorType: "ADMIN",
        actorId,
        action,
        requestId: input.requestId,
        targetType: "blog_article",
        targetId: article.id,
        metadata: {
          fingerprint,
          result,
          previousStatus: article.status,
          previousVersion: article.version,
        },
      });
      return result;
    });
  } catch (error) {
    const failure = error as { constraint_name?: string; cause?: { constraint_name?: string } };
    if (
      failure?.constraint_name === "blog_articles_slug_unique" ||
      failure?.cause?.constraint_name === "blog_articles_slug_unique"
    ) {
      throw new BlogEditorialError("SLUG_IN_USE", "Otro artículo ya utiliza ese slug.");
    }
    throw error;
  }
}

export async function saveBlogDraft(raw: z.input<typeof saveBlogDraftSchema>) {
  const { authUserId } = await requirePermission("blog:edit");
  return mutateBlog(
    { action: "blog:draft:save", input: saveBlogDraftSchema.parse(raw) },
    authUserId
  );
}

export async function publishBlogArticle(raw: z.input<typeof blogMutationSchema>) {
  const { authUserId } = await requirePermission("blog:publish");
  const result = await mutateBlog(
    { action: "blog:publish", input: blogMutationSchema.parse(raw) },
    authUserId
  );
  revalidateBlogPublication(result.slug, result.invalidateCategories);
  return result;
}

export async function archiveBlogArticle(raw: z.input<typeof blogMutationSchema>) {
  const { authUserId } = await requirePermission("blog:publish");
  const result = await mutateBlog(
    { action: "blog:archive", input: blogMutationSchema.parse(raw) },
    authUserId
  );
  if (result.invalidateCategories.length)
    revalidateBlogPublication(result.slug, result.invalidateCategories);
  return result;
}

export async function readBlogDraft(articleId: string) {
  await requirePermission("blog:edit");
  const id = z.string().uuid().parse(articleId);
  const [result] = await db
    .select({ article: blogArticles, revision: blogArticleRevisions })
    .from(blogArticles)
    .leftJoin(blogArticleRevisions, eq(blogArticleRevisions.id, blogArticles.draftRevisionId))
    .where(eq(blogArticles.id, id));
  if (!result) return null;
  const products = result.revision
    ? await db
        .select({
          productId: blogRevisionProducts.productId,
          variantId: blogRevisionProducts.variantId,
        })
        .from(blogRevisionProducts)
        .where(
          and(
            eq(blogRevisionProducts.revisionId, result.revision.id),
            eq(blogRevisionProducts.placement, "RELATED")
          )
        )
        .orderBy(asc(blogRevisionProducts.position))
    : [];
  return { ...result, relatedProducts: products };
}

export async function readPublishedBlogArticle(rawSlug: string) {
  const parsed = blogSlugSchema.safeParse(rawSlug);
  if (!parsed.success) return null;
  const [article] = await db
    .select({
      slug: blogArticles.slug,
      firstPublishedAt: blogArticles.firstPublishedAt,
      updatedAt: blogArticleRevisions.publishedAt,
      title: blogArticleRevisions.title,
      summary: blogArticleRevisions.summary,
      category: blogArticleRevisions.category,
      authorName: blogArticleRevisions.authorName,
      authorUrl: blogArticleRevisions.authorUrl,
      coverMediaId: blogArticleRevisions.coverMediaId,
      coverAlt: blogArticleRevisions.coverAlt,
      coverCaption: blogArticleRevisions.coverCaption,
      seoTitle: blogArticleRevisions.seoTitle,
      seoDescription: blogArticleRevisions.seoDescription,
      blocks: blogArticleRevisions.blocks,
      revisionId: blogArticleRevisions.id,
      relatedProducts: sql<{ productId: string; variantId: string | null }[]>`(
      SELECT COALESCE(jsonb_agg(jsonb_build_object('productId', ref.product_id, 'variantId', ref.variant_id)
        ORDER BY ref.position), '[]'::jsonb)
      FROM blog_revision_products ref
      WHERE ref.revision_id = ${blogArticleRevisions.id} AND ref.placement = 'RELATED'
    )`,
    })
    .from(blogArticles)
    .innerJoin(blogArticleRevisions, eq(blogArticleRevisions.id, blogArticles.publishedRevisionId))
    .where(
      and(
        eq(blogArticles.slug, parsed.data),
        eq(blogArticles.status, "PUBLISHED"),
        isNotNull(blogArticleRevisions.publishedAt)
      )
    );
  return article ?? null;
}
