import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import postgres from "postgres";
import { db } from "@/db";
import { assertLocalDatabaseTarget } from "@/lib/admin/test-target-guard";
import { applyProductBulkOperation } from "@/lib/admin/catalog/bulk-actions";
import { deleteProduct, updateProduct } from "@/lib/admin/catalog/service";
import { writeFeaturedProducts } from "@/lib/catalog/featured-product-storage";
import { adjustInventory, receiveInventory } from "@/lib/inventory/service";
import { CATALOG_CACHE_TAG } from "@/lib/catalog/catalog-cache";
import type { VerifiedAuthContextReady } from "@/lib/auth/rbac";
import type { CatalogStatus } from "@/lib/admin/catalog/types";
import { seedBulkProductFixtures } from "../fixtures/admin-product-bulk";
import { withConcurrentLock } from "../fixtures/postgres-race";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), invalidate: vi.fn() }));
vi.mock("@/lib/auth/rbac", () => ({ getVerifiedAuthContext: mocks.auth }));
vi.mock("next/cache", () => ({ revalidateTag: mocks.invalidate }));

const sql = postgres(assertLocalDatabaseTarget(process.env.DATABASE_URL), { max: 4 });
const auth: VerifiedAuthContextReady = {
  status: "READY",
  authUserId: randomUUID(),
  email: null,
  roles: ["SUPER_ADMIN"],
  permissions: new Set(["catalog:manage", "catalog:publish"]),
};
let data: Awaited<ReturnType<typeof seedBulkProductFixtures>>;
const entryId = `bulk-test-${randomUUID()}`;

async function target(index: number) {
  const id = data.products[index]!.id;
  const [row] = await sql<{ status: CatalogStatus; updated_at: Date }[]>`
    SELECT status, updated_at FROM products WHERE id=${id}`;
  return { id, status: row!.status, updatedAt: row!.updated_at.toISOString() };
}

describe("Concurrencia del catálogo administrativo", () => {
  beforeAll(async () => {
    data = await seedBulkProductFixtures(sql, 18);
    vi.stubEnv("CHECKOUT_PRIMARY_INVENTORY_LOCATION_CODE", "PR8-LOCAL");
    vi.stubEnv("INVENTORY_IDEMPOTENCY_TTL_MINUTES", "60");
    vi.stubEnv("INVENTORY_HMAC_SECRET", "temporary-inventory-testing-key-local-only");
    await sql`UPDATE inventory_locations SET code='PR8-LOCAL' WHERE code=${data.prefix}`;
    await sql`INSERT INTO storefront_menu_entries(entry_id, display_order) VALUES(${entryId}, 0)`;
  });
  beforeEach(() => {
    mocks.auth.mockResolvedValue(auth);
    mocks.invalidate.mockClear();
  });
  afterAll(async () => {
    await sql`DELETE FROM storefront_menu_entries WHERE entry_id=${entryId}`;
    await data?.cleanup();
    await sql.end();
    vi.unstubAllEnvs();
  });

  it("revalida el estado del producto si se archiva durante una selección editorial", async () => {
    const { id, slug } = data.products[0]!;
    await expect(
      withConcurrentLock(
        sql,
        async (tx) => {
          await tx`SELECT id FROM products WHERE id=${id} FOR UPDATE`;
          await tx`UPDATE products SET status='ARCHIVED' WHERE id=${id}`;
        },
        () =>
          db.transaction((tx) =>
            writeFeaturedProducts(tx, { entryId }, { mode: "manual", productSlugs: [slug] })
          )
      )
    ).rejects.toMatchObject({ code: "INVALID_FEATURED_PRODUCTS" });
    expect(
      await sql`SELECT product_id FROM storefront_menu_products WHERE entry_id=${entryId}`
    ).toHaveLength(0);
  });

  it("bloquea la eliminación si se confirma una referencia editorial después de la revisión", async () => {
    const product = await target(5);
    await expect(
      withConcurrentLock(
        sql,
        async (tx) => {
          await tx`INSERT INTO storefront_menu_products(entry_id,product_id,display_order) VALUES(${entryId},${product.id},0)`;
        },
        () =>
          deleteProduct(
            { productId: product.id, expectedUpdatedAt: product.updatedAt },
            { authContext: auth }
          )
      )
    ).rejects.toMatchObject({
      code: "PRODUCT_DELETE_BLOCKED",
      message: expect.stringContaining("menú"),
    });
    expect(
      await sql`SELECT product_id FROM storefront_menu_products WHERE entry_id=${entryId}`
    ).toEqual([{ product_id: product.id }]);
  });

  it("vuelve a comprobar los pedidos que se confirman mientras la eliminación espera", async () => {
    const product = await target(8);
    const variant = data.variants[8]!;
    await sql`DELETE FROM inventory_items WHERE variant_id=${variant.id}`;
    const lineId = randomUUID();
    await expect(
      withConcurrentLock(
        sql,
        async (tx) => {
          await tx`INSERT INTO order_items(id, order_id, variant_id, sku_snapshot,
        product_name_snapshot, variant_title_snapshot, unit_price_cents_snapshot, quantity, line_total_cents)
        VALUES(${lineId},${data.orderId},${variant.id},${variant.sku},'Pedido de prueba','Principal',2000,1,2000)`;
        },
        () =>
          deleteProduct(
            { productId: product.id, expectedUpdatedAt: product.updatedAt },
            { authContext: auth }
          )
      )
    ).rejects.toMatchObject({ code: "PRODUCT_HAS_ORDERS" });
    expect(await sql`SELECT id FROM order_items WHERE id=${lineId}`).toEqual([{ id: lineId }]);
  });

  it("conserva el saldo y el movimiento si un ajuste de inventario confirma primero", async () => {
    const product = await target(9);
    const variant = data.variants[9]!;
    const entry = randomUUID();
    try {
      await sql`UPDATE inventory_items SET quantity_on_hand=0 WHERE variant_id=${variant.id}`;
      await expect(
        withConcurrentLock(
          sql,
          async (tx) => {
            const [item] = await tx<{ id: string }[]>`
              UPDATE inventory_items SET quantity_on_hand=2 WHERE variant_id=${variant.id} RETURNING id`;
            await tx`INSERT INTO inventory_ledger_entries (
              id, inventory_item_id, movement_type, on_hand_delta, quantity_on_hand_after,
              quantity_reserved_after, quantity_allocated_after, reference_type, reference_id, actor_id
            ) VALUES(${entry},${item!.id},'MANUAL_ADJUSTMENT',2,2,0,0,'MANUAL_AUDIT',${entry},${auth.authUserId})`;
          },
          () =>
            deleteProduct(
              { productId: product.id, expectedUpdatedAt: product.updatedAt },
              { authContext: auth }
            )
        )
      ).rejects.toMatchObject({
        code: "PRODUCT_DELETE_BLOCKED",
        message: expect.stringContaining("inventario"),
      });
      expect(await sql`SELECT id FROM inventory_ledger_entries WHERE id=${entry}`).toEqual([
        { id: entry },
      ]);
      expect(
        await sql`SELECT quantity_on_hand FROM inventory_items WHERE variant_id=${variant.id}`
      ).toEqual([{ quantity_on_hand: 2 }]);
    } finally {
      await sql`DELETE FROM inventory_ledger_entries WHERE id=${entry}`;
    }
  });

  it("serializa las referencias de accesorios aunque su sección esté desactivada", async () => {
    const subject = await target(4);
    const accessory = data.products[7]!;
    const variant = data.variants[7]!;
    await expect(
      withConcurrentLock(
        sql,
        async (tx) => {
          await tx`DELETE FROM products WHERE id=${accessory.id}`;
        },
        () =>
          updateProduct(
            {
              productId: subject.id,
              expectedUpdatedAt: subject.updatedAt,
              pdpConfig: { accessories: { enabled: false, variantIds: [variant.id] } },
            },
            { authContext: auth }
          )
      )
    ).rejects.toMatchObject({ code: "INVALID_PDP_REFERENCE" });
  });

  it("reconoce accesorios con UUID en mayúsculas", async () => {
    const product = await target(6);
    const subject = data.products[4]!;
    const variant = data.variants[6]!;
    await sql`UPDATE products SET pdp_config=${sql.json({ accessories: { enabled: false, variantIds: [variant.id.toUpperCase()] } })} WHERE id=${subject.id}`;
    await sql`UPDATE products SET pdp_config='{}' WHERE id=${data.products[7]!.id}`;
    await expect(
      deleteProduct(
        { productId: product.id, expectedUpdatedAt: product.updatedAt },
        { authContext: auth }
      )
    ).rejects.toMatchObject({
      code: "PRODUCT_DELETE_BLOCKED",
      message: expect.stringContaining("otra ficha"),
    });
  });

  it.each(["receipt", "physical-count"] as const)(
    "rechaza el primer ingreso %s si se elimina la variante mientras espera",
    async (mode) => {
      const variant = data.variants[mode === "receipt" ? 12 : 13]!;
      await sql`DELETE FROM inventory_items WHERE variant_id=${variant.id}`;
      const input = {
        attemptId: randomUUID(),
        variantId: variant.id,
        referenceId: randomUUID(),
        actorId: auth.authUserId,
      };
      const result = await withConcurrentLock(
        sql,
        async (tx) => {
          await tx`DELETE FROM product_variants WHERE id=${variant.id}`;
        },
        () =>
          mode === "receipt"
            ? receiveInventory({ ...input, quantity: 2 })
            : adjustInventory({
                ...input,
                commandKind: "PHYSICAL_COUNT",
                countedQuantity: 2,
                reason: "Recuento de prueba",
              })
      );
      expect(result).toMatchObject({
        success: false,
        code: mode === "receipt" ? "VARIANT_NOT_FOUND" : "INVENTORY_ITEM_NOT_FOUND",
      });
      expect(await sql`SELECT FROM inventory_items WHERE variant_id=${variant.id}`).toHaveLength(0);
    }
  );

  it("emite una sola auditoría al ejecutar reintentos concurrentes e invalida solo lotes con éxito", async () => {
    const product = await target(15);
    const archive = { operation: "archive" as const, targets: [product], requestId: randomUUID() };
    const replayed = await Promise.all([
      applyProductBulkOperation(archive),
      applyProductBulkOperation(archive),
    ]);
    expect(replayed).toEqual(Array(2).fill({ success: true, data: [{ id: product.id }] }));
    const archived = await target(15);
    await expect(
      applyProductBulkOperation({
        operation: "restore",
        targets: [archived],
        requestId: randomUUID(),
      })
    ).resolves.toMatchObject({
      success: true,
      data: [{ id: product.id }],
    });
    const ordered = await target(3);
    const empty = await target(17);
    await sql`DELETE FROM inventory_items WHERE variant_id=${data.variants[17]!.id}`;
    const deleteRequest = {
      operation: "delete" as const,
      targets: [empty, ordered],
      confirmation: "ELIMINAR",
      requestId: randomUUID(),
    };
    const deletions = await Promise.all([
      applyProductBulkOperation(deleteRequest),
      applyProductBulkOperation(deleteRequest),
    ]);
    for (const result of deletions)
      expect(result).toMatchObject({
        success: true,
        data: [{ id: empty.id }, { id: ordered.id, code: "PRODUCT_HAS_ORDERS" }],
      });
    const events = await sql`SELECT action, COUNT(*)::int AS total FROM audit_events
      WHERE target_id IN (${product.id}, ${empty.id}) GROUP BY action ORDER BY action`;
    expect(events).toEqual([
      { action: "catalog:product:archive", total: 1 },
      { action: "catalog:product:delete", total: 1 },
      { action: "catalog:product:restore", total: 1 },
    ]);
    expect(mocks.invalidate).toHaveBeenCalledTimes(5);
    expect(mocks.invalidate.mock.calls).toEqual(Array(5).fill([CATALOG_CACHE_TAG, "max"]));
    await applyProductBulkOperation({
      operation: "delete",
      targets: [ordered],
      requestId: randomUUID(),
    });
    expect(mocks.invalidate).toHaveBeenCalledTimes(5);
  });
});
