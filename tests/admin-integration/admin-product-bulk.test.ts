import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import postgres from "postgres";
import { assertLocalDatabaseTarget } from "@/lib/admin/test-target-guard";
import { getAdminProductCounts, getAdminProductList } from "@/lib/admin/catalog/readers";
import {
  applyProductBulkOperation,
  previewProductDeletion,
} from "@/lib/admin/catalog/bulk-actions";
import { PostgresProductDetailReader } from "@/lib/catalog/postgres-product-detail-reader";
import type { VerifiedAuthContextReady } from "@/lib/auth/rbac";
import type { CatalogStatus } from "@/lib/admin/catalog/types";
import { seedBulkProductFixtures } from "../fixtures/admin-product-bulk";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), invalidate: vi.fn() }));
vi.mock("@/lib/auth/rbac", () => ({ getVerifiedAuthContext: mocks.auth }));
vi.mock("@/lib/catalog/catalog-cache", () => ({ revalidateStorefrontCatalog: mocks.invalidate }));

const auth: VerifiedAuthContextReady = {
  status: "READY",
  authUserId: randomUUID(),
  email: null,
  roles: ["SUPER_ADMIN"],
  permissions: new Set(["catalog:manage", "catalog:publish"]),
};
const sql = postgres(assertLocalDatabaseTarget(process.env.DATABASE_URL), { max: 1 });
const storefront = new PostgresProductDetailReader();
let data: Awaited<ReturnType<typeof seedBulkProductFixtures>>;

async function target(index: number) {
  const [row] = await sql<{ id: string; status: CatalogStatus; updated_at: Date }[]>`
    SELECT id,status,updated_at FROM products WHERE id=${data.products[index]!.id}`;
  return { id: row!.id, status: row!.status, updatedAt: row!.updated_at.toISOString() };
}

describe("Acciones masivas de productos con PostgreSQL", () => {
  beforeAll(async () => {
    data = await seedBulkProductFixtures(sql, 112);
  });
  beforeEach(() => {
    mocks.auth.mockResolvedValue(auth);
    mocks.invalidate.mockClear();
  });
  afterAll(async () => {
    await data?.cleanup();
    await sql.end();
  });

  it("cuenta productos fuera de la página, excluye archivados e ignora stock inactivo", async () => {
    const scope = { search: data.prefix, brandId: data.brandId, categoryId: data.categoryId };
    expect(await getAdminProductCounts(scope, { authContext: auth })).toEqual({
      active: 111,
      published: 3,
      draft: 108,
      archived: 1,
      missing_photo: 0,
      in_stock: 105,
      out_of_stock: 6,
    });
    const withStock = await getAdminProductList(
      { ...scope, pending: "in-stock", page: 2 },
      { authContext: auth }
    );
    expect(withStock).toMatchObject({ total: 105, page: 2, totalPages: 6 });
    expect(withStock.items).toHaveLength(20);
    expect(
      withStock.items.every(
        ({ status, activeVariantAts }) => status !== "ARCHIVED" && activeVariantAts > 0
      )
    ).toBe(true);
    const published = await getAdminProductList(
      { ...scope, status: "PUBLISHED", pending: "in-stock" },
      { authContext: auth }
    );
    expect(published.total).toBe(1);
    expect(published.items[0]).toMatchObject({
      id: data.products[0]!.id,
      activeVariants: 2,
      activeVariantAts: 4,
    });
    expect(
      await getAdminProductList({ ...scope, pending: "stock" }, { authContext: auth })
    ).toMatchObject({
      total: 6,
      items: expect.arrayContaining([
        expect.objectContaining({ id: data.products[1]!.id, activeVariantAts: 0 }),
      ]),
    });
    expect(
      await getAdminProductList({ ...scope, status: "ARCHIVED", page: 5 }, { authContext: auth })
    ).toMatchObject({
      total: 1,
      page: 1,
      items: [expect.objectContaining({ id: data.products[2]!.id })],
    });
  });

  it("archiva y restaura por producto, conserva relaciones e invalida una vez por cada lote", async () => {
    const [first, second] = await Promise.all([target(0), target(1)]);
    const archive = {
      operation: "archive" as const,
      targets: [first, second],
      requestId: randomUUID(),
    };
    expect(await storefront.getPublishedProductBySlug(data.products[0]!.slug)).not.toBeNull();
    await expect(applyProductBulkOperation(archive)).resolves.toMatchObject({
      success: true,
      data: [{ id: first.id }, { id: second.id }],
    });
    expect(mocks.invalidate).toHaveBeenCalledTimes(1);
    await expect(storefront.getPublishedProductBySlug(data.products[0]!.slug)).resolves.toBeNull();
    expect(await sql`SELECT id FROM product_variants WHERE product_id=${first.id}`).toHaveLength(2);
    expect(
      (await sql`SELECT primary_media_id FROM products WHERE id=${first.id}`)[0]?.primary_media_id
    ).toBe(data.mediaId);
    await expect(applyProductBulkOperation(archive)).resolves.toMatchObject({
      success: true,
      data: [{ id: first.id }, { id: second.id }],
    });
    const [archivedA, archivedB] = await Promise.all([target(0), target(1)]);
    await expect(
      applyProductBulkOperation({
        operation: "restore",
        targets: [archivedA, archivedB],
        requestId: randomUUID(),
      })
    ).resolves.toMatchObject({ success: true, data: [{ id: first.id }, { id: second.id }] });
    expect(await target(0)).toMatchObject({ status: "DRAFT" });
    expect(await target(1)).toMatchObject({ status: "DRAFT" });
    await expect(storefront.getPublishedProductBySlug(data.products[0]!.slug)).resolves.toBeNull();
    expect(
      await sql`SELECT action FROM audit_events WHERE target_id=${first.id} ORDER BY timestamp, id`
    ).toEqual([{ action: "catalog:product:archive" }, { action: "catalog:product:restore" }]);
  });

  it("borra el producto elegible, retiene pedidos, movimientos y referencias y reproduce la solicitud", async () => {
    const [ordered, ledger, free, references] = await Promise.all([
      target(3),
      target(4),
      target(5),
      target(6),
    ]);
    const targets = [ordered, ledger, free, references];
    await expect(previewProductDeletion(targets)).resolves.toMatchObject({
      success: true,
      data: [
        { id: ordered.id, code: "PRODUCT_HAS_ORDERS" },
        {
          id: ledger.id,
          code: "PRODUCT_DELETE_BLOCKED",
          error: expect.stringContaining("movimientos"),
        },
        { id: free.id },
        {
          id: references.id,
          code: "PRODUCT_DELETE_BLOCKED",
          error: expect.stringContaining("otra ficha"),
        },
      ],
    });
    const request = { operation: "delete" as const, targets, requestId: randomUUID() };
    await expect(
      storefront.getPublishedProductBySlug(data.products[5]!.slug)
    ).resolves.not.toBeNull();
    await expect(applyProductBulkOperation(request)).resolves.toMatchObject({ success: false });
    expect(mocks.invalidate).not.toHaveBeenCalled();
    const outcomes = {
      success: true,
      data: [
        { id: ordered.id, code: "PRODUCT_HAS_ORDERS" },
        { id: ledger.id, code: "PRODUCT_DELETE_BLOCKED" },
        { id: free.id },
        { id: references.id, code: "PRODUCT_DELETE_BLOCKED" },
      ],
    };
    await expect(
      applyProductBulkOperation({ ...request, confirmation: "ELIMINAR" })
    ).resolves.toMatchObject(outcomes);
    expect(mocks.invalidate).toHaveBeenCalledTimes(1);
    await expect(
      applyProductBulkOperation({ ...request, confirmation: "ELIMINAR" })
    ).resolves.toMatchObject(outcomes);
    expect(await sql`SELECT id FROM products WHERE id=${free.id}`).toHaveLength(0);
    await expect(storefront.getPublishedProductBySlug(data.products[5]!.slug)).resolves.toBeNull();
    expect(await sql`SELECT id FROM order_items WHERE order_id=${data.orderId}`).toHaveLength(1);
    expect(
      await sql`SELECT id FROM inventory_ledger_entries WHERE inventory_item_id=${data.ledgerId}`
    ).toHaveLength(1);
    expect(await sql`SELECT id FROM media_assets WHERE id=${data.mediaId}`).toHaveLength(1);
    expect(await sql`SELECT action FROM audit_events WHERE target_id=${free.id}`).toEqual([
      { action: "catalog:product:delete" },
    ]);
  });

  it("aplica los permisos de publicación y rechaza identificadores, duplicados y estados obsoletos", async () => {
    const published = await target(3);
    const draft = await target(7);
    const request = {
      operation: "archive" as const,
      targets: [published, draft],
      requestId: randomUUID(),
    };
    mocks.auth.mockResolvedValue({ ...auth, permissions: new Set() });
    await expect(applyProductBulkOperation(request)).resolves.toMatchObject({ success: false });
    mocks.auth.mockResolvedValue({ ...auth, permissions: new Set(["catalog:manage"]) });
    await expect(
      applyProductBulkOperation({ ...request, targets: [draft, draft] })
    ).resolves.toMatchObject({ success: false });
    await expect(
      applyProductBulkOperation({ ...request, targets: [{ ...draft, id: "invalid" }] })
    ).resolves.toMatchObject({ success: false });
    await expect(
      applyProductBulkOperation({ ...request, targets: [{ ...draft, status: "PUBLISHED" }] })
    ).resolves.toMatchObject({
      success: true,
      data: [{ id: draft.id, code: "STALE_WRITE_CONFLICT" }],
    });
    await expect(applyProductBulkOperation(request)).resolves.toMatchObject({
      success: true,
      data: [{ id: published.id, code: "FORBIDDEN" }, { id: draft.id }],
    });
  });
});
