"use server";

import { inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { products } from "@/db/schema";
import { getVerifiedAuthContext } from "@/lib/auth/rbac";
import { revalidateStorefrontCatalog } from "@/lib/catalog/catalog-cache";
import type { ActionResult } from "./actions";
import { mapDomainErrorToUi } from "./error-mapping";
import { inspectProductDeletion } from "./product-deletion";
import { deleteProduct, transitionProductStatus } from "./service";

const targetsSchema = z
  .array(
    z.object({
      id: z
        .string()
        .uuid()
        .transform((id) => id.toLowerCase()),
      status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]),
      updatedAt: z.string().datetime(),
    })
  )
  .min(1)
  .max(20)
  .refine((targets) => new Set(targets.map(({ id }) => id)).size === targets.length);

const requestSchema = z.object({
  operation: z.enum(["archive", "restore", "delete"]),
  targets: targetsSchema,
  requestId: z.string().uuid(),
  confirmation: z.string().max(8).optional(),
});

export type ProductBulkOperation = "archive" | "restore" | "delete";
export type ProductBulkTarget = z.input<typeof targetsSchema>[number];
export interface ProductBulkResult {
  id: string;
  error?: string;
  code?: string;
}

async function getCatalogOperator() {
  const auth = await getVerifiedAuthContext();
  return auth.status === "READY" && auth.permissions.has("catalog:manage") ? auth : null;
}

export async function previewProductDeletion(
  input: ProductBulkTarget[]
): Promise<ActionResult<ProductBulkResult[]>> {
  const auth = await getCatalogOperator();
  if (!auth) return { success: false, error: "No tienes permisos de gestión de catálogo." };
  const parsed = targetsSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "La selección de productos no es válida." };

  try {
    const rows = await db
      .select({
        id: products.id,
        slug: products.slug,
        status: products.status,
        updatedAt: products.updatedAt,
      })
      .from(products)
      .where(
        inArray(
          products.id,
          parsed.data.map(({ id }) => id)
        )
      );
    const byId = new Map(rows.map((row) => [row.id, row]));
    const results = await Promise.all(
      parsed.data.map(async (target): Promise<ProductBulkResult> => {
        const { id } = target;
        const product = byId.get(id);
        if (!product) return { id, error: "El producto ya no existe.", code: "PRODUCT_NOT_FOUND" };
        if (product.status === "PUBLISHED" && !auth.permissions.has("catalog:publish"))
          return {
            id,
            error: "Eliminar un producto en la tienda requiere permiso de publicación.",
            code: "FORBIDDEN",
          };
        if (
          product.status !== target.status ||
          product.updatedAt.getTime() !== Date.parse(target.updatedAt)
        )
          return {
            id,
            error: "El producto cambió. Actualiza el listado antes de continuar.",
            code: "STALE_WRITE_CONFLICT",
          };
        const { error } = await inspectProductDeletion(product);
        return error ? { id, ...mapDomainErrorToUi(error) } : { id };
      })
    );
    return { success: true, data: results };
  } catch (error) {
    return { success: false, ...mapDomainErrorToUi(error) };
  }
}

export async function applyProductBulkOperation(
  input: z.input<typeof requestSchema>
): Promise<ActionResult<ProductBulkResult[]>> {
  const auth = await getCatalogOperator();
  if (!auth) return { success: false, error: "No tienes permisos de gestión de catálogo." };
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success)
    return { success: false, error: "La operación o la selección no es válida." };
  const { operation, targets, requestId, confirmation } = parsed.data;
  if (operation === "delete" && targets.length > 1 && confirmation !== "ELIMINAR") {
    return { success: false, error: "Escribe ELIMINAR para confirmar el borrado múltiple." };
  }

  // One transaction per product preserves independent outcomes for mixed batches.
  const results: ProductBulkResult[] = [];
  for (const target of targets) {
    const { id, status, updatedAt } = target;
    if (
      (operation === "restore" && status !== "ARCHIVED") ||
      (operation === "archive" && status === "ARCHIVED")
    ) {
      results.push({ id, error: "El estado del producto no corresponde a esta acción." });
      continue;
    }
    const mutation = {
      productId: id,
      expectedStatus: status,
      expectedUpdatedAt: updatedAt,
      mutationRequestId: `${requestId}:${id}`,
    };
    try {
      if (operation === "delete") {
        await deleteProduct(mutation, { authContext: auth });
      } else {
        await transitionProductStatus(
          { ...mutation, targetStatus: operation === "archive" ? "ARCHIVED" : "DRAFT" },
          { authContext: auth }
        );
      }
      results.push({ id });
    } catch (error) {
      results.push({ id, ...mapDomainErrorToUi(error) });
    }
  }
  if (results.some(({ error }) => !error)) revalidateStorefrontCatalog();
  return { success: true, data: results };
}
