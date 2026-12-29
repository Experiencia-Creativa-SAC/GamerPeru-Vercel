import "server-only";

import { sql, type SQLWrapper } from "drizzle-orm";
import { db } from "@/db";
import { CatalogDomainError } from "./types";

const blockerMessages = {
  orders: "El producto está vinculado a pedidos históricos.",
  inventory: "El producto tiene existencias, reservas o movimientos de inventario.",
  carts: "El producto está vinculado a carritos.",
  reviews: "El producto tiene reseñas vinculadas.",
  favorites: "El producto está guardado en favoritos.",
  imports: "El producto está vinculado a registros de importación.",
  editorial: "El producto está referenciado en el menú o en una sección de la tienda.",
  references: "El producto está vinculado a otra ficha de producto.",
  blog: "El producto forma parte de una revisión del blog.",
  uploads: "Hay una carga de imágenes pendiente para este producto.",
};

export async function inspectProductDeletion(
  product: { id: string; slug: string },
  executor: { execute: (query: SQLWrapper) => Promise<unknown> } = db
) {
  const [usage] = (await executor.execute(sql`
    WITH variants AS (
      SELECT id, sku FROM product_variants WHERE product_id = ${product.id}::uuid
    ), stock AS (
      SELECT ii.* FROM inventory_items ii JOIN variants v ON v.id = ii.variant_id
    )
    SELECT
      CASE
        WHEN EXISTS (SELECT FROM order_items WHERE variant_id IN (SELECT id FROM variants))
          THEN 'orders'
        WHEN EXISTS (SELECT FROM stock WHERE quantity_on_hand > 0 OR quantity_reserved > 0 OR quantity_allocated > 0)
          OR EXISTS (SELECT FROM inventory_reservations WHERE inventory_item_id IN (SELECT id FROM stock))
          OR EXISTS (SELECT FROM inventory_ledger_entries WHERE inventory_item_id IN (SELECT id FROM stock))
          THEN 'inventory'
        WHEN EXISTS (SELECT FROM cart_items WHERE variant_id IN (SELECT id FROM variants))
          THEN 'carts'
        WHEN EXISTS (SELECT FROM product_reviews WHERE product_id = ${product.id}::uuid)
          THEN 'reviews'
        WHEN EXISTS (SELECT FROM wishlist_items WHERE product_id = ${product.id}::uuid)
          THEN 'favorites'
        WHEN EXISTS (SELECT FROM ai_research_job_items WHERE target_product_id = ${product.id}::uuid)
          OR EXISTS (SELECT FROM ai_product_proposals WHERE applied_product_id = ${product.id}::uuid)
          THEN 'imports'
        WHEN EXISTS (SELECT FROM home_section_products WHERE product_id = ${product.id}::uuid)
          OR EXISTS (SELECT FROM storefront_menu_products WHERE product_id = ${product.id}::uuid)
          OR EXISTS (SELECT FROM home_sections WHERE content #> '{selection,productSlugs}' ? ${product.slug})
          OR EXISTS (SELECT FROM storefront_menu_entries WHERE product_selection->'productSlugs' ? ${product.slug})
          THEN 'editorial'
        WHEN EXISTS (SELECT FROM blog_revision_products WHERE product_id = ${product.id}::uuid)
          THEN 'blog'
        WHEN EXISTS (
            SELECT FROM product_media
            WHERE product_id <> ${product.id}::uuid AND variant_id IN (SELECT id FROM variants)
          )
          OR EXISTS (
            SELECT FROM products p
            WHERE p.id <> ${product.id}::uuid
              AND EXISTS (
                SELECT FROM jsonb_array_elements_text(CASE
                  WHEN jsonb_typeof(p.pdp_config #> '{accessories,variantIds}') = 'array'
                  THEN p.pdp_config #> '{accessories,variantIds}' ELSE '[]'::jsonb END
                ) AS accessory(variant_id)
                JOIN variants v ON v.id::text = lower(accessory.variant_id)
              )
          )
          OR EXISTS (
            SELECT FROM product_story_revisions
            WHERE product_id <> ${product.id}::uuid AND (
              blocks @> jsonb_build_array(jsonb_build_object('type','related_products','payload',
                jsonb_build_object('productSlugs',jsonb_build_array(${product.slug}::text))))
              OR blocks @> jsonb_build_array(jsonb_build_object('type','related_products','payload',
                jsonb_build_object('productIds',jsonb_build_array(${product.id}::text))))
            )
          )
          THEN 'references'
        WHEN EXISTS (
          SELECT FROM media_uploads WHERE status = 'PENDING' AND expires_at > NOW()
            AND (subject_id = ${product.id}::uuid OR variant_id IN (SELECT id FROM variants))
        )
          THEN 'uploads'
      END AS blocker,
      (SELECT COALESCE(json_agg(sku ORDER BY sku), '[]'::json) FROM variants) AS skus
  `)) as { blocker: keyof typeof blockerMessages | null; skus: string[] }[];
  if (!usage) throw new Error("No se pudo verificar si el producto tiene dependencias.");
  return {
    skus: usage.skus,
    error: usage.blocker
      ? new CatalogDomainError(
          `${blockerMessages[usage.blocker]} Puedes archivarlo para retirarlo sin perder estos registros.`,
          usage.blocker === "orders" ? "PRODUCT_HAS_ORDERS" : "PRODUCT_DELETE_BLOCKED",
          409
        )
      : null,
  };
}
