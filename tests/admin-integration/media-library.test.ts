import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  attachLibraryImagesAction,
  listMediaLibraryAction,
  listMediaUsageAction,
} from "@/lib/admin/media/library-actions";
import { detachProductMedia } from "@/lib/admin/catalog/media-service";
import { InMemoryCatalogStorageAdapter } from "@/lib/admin/catalog/media-storage";
import { CatalogDomainError } from "@/lib/admin/catalog/types";
import { confirmLibraryUpload, requestLibraryUpload } from "@/lib/admin/media/library-upload";
import { findUpload } from "@/lib/admin/media/upload-ledger";
import { assertLocalDatabaseTarget } from "@/lib/admin/test-target-guard";
import type { VerifiedAuthContextReady } from "@/lib/auth/rbac";
import { R2_BUCKETS } from "@/lib/storage/r2-buckets";
import { seedMediaLibraryFixtures } from "../fixtures/admin-media-library";

vi.mock("@/lib/auth/rbac", () => ({
  requirePermission: vi.fn(async () => {
    if (!allowed) throw new CatalogDomainError("Sin permiso", "FORBIDDEN", 403);
    return auth;
  }),
}));
vi.mock("@/lib/catalog/catalog-cache", () => ({ revalidateStorefrontCatalog: vi.fn() }));
import { revalidateStorefrontCatalog } from "@/lib/catalog/catalog-cache";

const sql = postgres(assertLocalDatabaseTarget(process.env.DATABASE_URL), { max: 4 });
const auth: VerifiedAuthContextReady = {
  status: "READY",
  roles: ["ADMIN_CATALOG"],
  permissions: new Set(["catalog:manage"]),
  authUserId: randomUUID(),
  email: null,
};
let allowed = true;
let fixture: Awaited<ReturnType<typeof seedMediaLibraryFixtures>>;

beforeAll(async () => {
  fixture = await seedMediaLibraryFixtures(sql);
});
afterAll(async () => {
  if (fixture) await fixture.cleanup();
  await sql.end();
});

describe("biblioteca multimedia", () => {
  it("pagina, filtra por nombre, formato, asignación y fecha peruana, y ordena sin revelar comprobantes", async () => {
    const query = { search: fixture.prefix };
    const first = await listMediaLibraryAction(query);
    const second = await listMediaLibraryAction({ ...query, page: 2 });
    expect(first.ok && first.data.images).toHaveLength(24);
    expect(first.ok && first.data.hasNext).toBe(true);
    expect(second.ok && second.data.images.map((row) => row.id)).toEqual([
      fixture.assets[1]!.id,
      fixture.assets[0]!.id,
    ]);
    expect(second.ok && second.data.hasNext).toBe(false);
    expect(
      await listMediaLibraryAction({ ...query, search: fixture.proof.object_key })
    ).toMatchObject({ ok: true, data: { images: [] } });
    expect(await listMediaLibraryAction({ ...query, search: fixture.prefix + "%" })).toMatchObject({
      ok: true,
      data: { images: [] },
    });
    const filtered = await listMediaLibraryAction({
      ...query,
      format: "image/webp",
      assignment: "unassigned",
      from: "2026-07-02",
      to: "2026-07-05",
      sort: "largest",
    });
    expect(filtered.ok && filtered.data.images.map((row) => row.id)).toEqual([
      fixture.assets[3]!.id,
      fixture.assets[1]!.id,
    ]);
    expect(await listMediaLibraryAction({ ...query, assignment: "assigned" })).toMatchObject({
      ok: true,
      data: { images: [{ id: fixture.assets[25]!.id }] },
    });
    expect(await listMediaUsageAction(fixture.assets[25]!.id, 1)).toMatchObject({
      ok: true,
      data: { items: [{ productId: fixture.catalog[0]!.id, placement: "PRIMARY" }] },
    });
  });

  it("reutiliza el activo desde dos productos, registra variantes e impide duplicados y auditorías en confirmaciones simultáneas", async () => {
    const first = fixture.assets[2]!;
    const second = fixture.assets[4]!;
    const productId = fixture.catalog[0]!.id;
    const input = {
      placement: "GALLERY" as const,
      productId,
      variantId: fixture.variants[0]!.id,
      assetIds: [first.id, first.id, second.id],
    };
    const results = await Promise.all([
      attachLibraryImagesAction(input),
      attachLibraryImagesAction(input),
    ]);
    expect(results.map((result) => (result.ok ? result.data.linked : -1)).sort()).toEqual([0, 2]);
    expect(revalidateStorefrontCatalog).toHaveBeenCalledTimes(1);
    const reused = await attachLibraryImagesAction({
      ...input,
      productId: fixture.catalog[1]!.id,
      variantId: null,
      assetIds: [first.id],
    });
    expect(reused).toMatchObject({ ok: true, data: { linked: 1 } });
    const usages = await listMediaUsageAction(first.id, 1);
    expect(
      usages.ok && usages.data.items.map((usage) => [usage.productId, usage.variantId])
    ).toEqual([
      [productId, fixture.variants[0]!.id],
      [fixture.catalog[1]!.id, null],
    ]);
    const [audit] =
      await sql`select count(*)::int as count from audit_events where metadata->>'product_id' = ${productId} and metadata->>'source' = 'library'`;
    expect(audit?.count).toBe(2);
    const [asset] =
      await sql`select count(*)::int as count from media_assets where object_key = ${first.object_key}`;
    expect(asset?.count).toBe(1);
  });

  it("conserva el mismo vínculo para la historia y el original después de desvincular de la galería", async () => {
    const asset = fixture.assets[6]!;
    const productId = fixture.catalog[0]!.id;
    const story = await attachLibraryImagesAction({
      placement: "STORY",
      productId,
      assetIds: [asset.id],
    });
    if (!story.ok) throw new Error(story.error);
    const link = story.data.media[0]!;
    expect(link.placement).toBe("STORY");
    expect(
      await attachLibraryImagesAction({
        placement: "GALLERY",
        productId,
        variantId: null,
        assetIds: [asset.id],
      })
    ).toMatchObject({
      ok: true,
      data: { linked: 1, media: [{ placement: "GALLERY", productMediaId: link.productMediaId }] },
    });
    const revisionId = randomUUID();
    await sql`insert into product_story_revisions (id, product_id, revision_number, status, blocks)
      values (${revisionId}, ${productId}, 1, 'DRAFT', ${sql.json([{ type: "image_text", payload: { mediaKey: asset.object_key } }])})`;
    await detachProductMedia(
      { productId, productMediaId: link.productMediaId, mutationRequestId: randomUUID() },
      { authContext: auth }
    );
    expect(
      await sql`select id, placement from product_media where product_id = ${productId} and media_asset_id = ${asset.id}`
    ).toEqual([{ id: link.productMediaId, placement: "STORY" }]);
    await sql`delete from product_story_revisions where id = ${revisionId}`;
    await detachProductMedia(
      { productId, productMediaId: link.productMediaId, mutationRequestId: randomUUID() },
      { authContext: auth }
    );
    expect(
      await sql`select id from product_media where product_id = ${productId} and media_asset_id = ${asset.id}`
    ).toHaveLength(0);
    expect(await sql`select id from media_assets where id = ${asset.id}`).toHaveLength(1);
  });

  it("rechaza comprobantes, variantes ajenas y sesiones sin permiso sin vincular parcialmente", async () => {
    const productId = fixture.catalog[0]!.id;
    const input = {
      placement: "GALLERY" as const,
      productId,
      variantId: null,
      assetIds: [fixture.assets[8]!.id, fixture.proof.id],
    };
    expect(await attachLibraryImagesAction(input)).toMatchObject({
      ok: false,
      code: "MEDIA_LIBRARY_UNAVAILABLE",
    });
    expect(
      await attachLibraryImagesAction({ ...input, variantId: fixture.variants[1]!.id })
    ).toMatchObject({ ok: false, code: "MEDIA_VARIANT_PRODUCT_MISMATCH" });
    expect(
      await sql`select id from product_media where product_id = ${productId} and media_asset_id in ${sql(input.assetIds)}`
    ).toHaveLength(0);
    allowed = false;
    try {
      expect(await listMediaLibraryAction({})).toMatchObject({ ok: false, code: "FORBIDDEN" });
      expect(await listMediaUsageAction(fixture.proof.id, 1)).toMatchObject({
        ok: false,
        code: "FORBIDDEN",
      });
      expect(await attachLibraryImagesAction(input)).toMatchObject({
        ok: false,
        code: "FORBIDDEN",
      });
    } finally {
      allowed = true;
    }
  });

  it("registra una subida directa a R2 una sola vez, conserva el nombre buscable y no consume almacenamiento al vincular", async () => {
    const storage = new InMemoryCatalogStorageAdapter();
    const options = { authContext: auth, storageAdapter: storage };
    const bytes = readFileSync("tests/fixtures/media/opaque.webp");
    const upload = await requestLibraryUpload(
      {
        fileName: fixture.prefix + " Álbum.webp",
        mimeType: "image/webp",
        fileSizeBytes: bytes.length,
      },
      options
    );
    const authorization = await findUpload(upload.uploadId);
    const key = authorization!.objectKey;
    storage.setObject(R2_BUCKETS.PUBLIC_MEDIA, key, bytes, "image/webp");
    try {
      const row = await confirmLibraryUpload({ uploadId: upload.uploadId }, options);
      expect(await confirmLibraryUpload({ uploadId: upload.uploadId }, options)).toEqual(row);
      expect(
        await listMediaLibraryAction({ search: fixture.prefix + " Álbum.webp" })
      ).toMatchObject({
        ok: true,
        data: {
          images: [{ id: row.mediaAssetId, name: fixture.prefix + "-album.webp", assigned: false }],
        },
      });
      const productId = fixture.catalog[0]!.id;
      const linked = await attachLibraryImagesAction({
        productId,
        placement: "GALLERY",
        variantId: null,
        assetIds: [row.mediaAssetId],
      });
      if (!linked.ok) throw new Error(linked.error);
      await detachProductMedia(
        {
          productId,
          productMediaId: linked.data.media[0]!.productMediaId,
          mutationRequestId: randomUUID(),
        },
        { authContext: auth }
      );
      expect(storage.hasObject(R2_BUCKETS.PUBLIC_MEDIA, key)).toBe(true);
      const [audit] =
        await sql`select count(*)::int as count from audit_events where action = 'catalog:media:upload' and target_id = ${row.mediaAssetId}`;
      expect(audit?.count).toBe(1);
    } finally {
      await sql.begin(async (tx) => {
        await tx`update media_storage_budget set used_bytes = used_bytes - ${bytes.length}
          where id = 1 and exists(select 1 from media_uploads where id = ${upload.uploadId} and status = 'READY')`;
        await tx`delete from media_uploads where id = ${upload.uploadId}`;
        await tx`delete from audit_events where actor_id = ${auth.authUserId} and action = 'catalog:media:upload'`;
        await tx`delete from media_assets where object_key = ${key}`;
      });
    }
  });
});
