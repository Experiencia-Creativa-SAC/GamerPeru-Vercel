import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import { InMemoryCatalogStorageAdapter } from "@/lib/admin/catalog/media-storage";
import { CatalogDomainError } from "@/lib/admin/catalog/types";
import {
  deleteLibraryImagesAction,
  listMediaLibraryAction,
} from "@/lib/admin/media/library-actions";
import { deleteLibraryImages } from "@/lib/admin/media/library-deletion";
import { readMediaLibrarySummary } from "@/lib/admin/media/library-reader";
import { assertLocalDatabaseTarget } from "@/lib/admin/test-target-guard";
import { R2_BUCKETS } from "@/lib/storage/r2-buckets";
import { seedHomeImageUses, seedMediaLibraryFixtures } from "../fixtures/admin-media-library";

vi.mock("@/lib/auth/rbac", () => ({
  requirePermission: vi.fn(async () => {
    if (!allowed) throw new CatalogDomainError("Sin permiso", "FORBIDDEN", 403);
    return { authUserId: administrator };
  }),
}));

const administrator = randomUUID();
let allowed = true;
const sql = postgres(assertLocalDatabaseTarget(process.env.DATABASE_URL), { max: 4 });
let fixture: Awaited<ReturnType<typeof seedMediaLibraryFixtures>>;
const extraIds: string[] = [];
const uploadIds: string[] = [];

async function newAsset() {
  const id = randomUUID();
  const key = "products/deletion-test/" + id + ".jpg";
  await sql`insert into media_assets (id,object_key,mime_type,file_size_bytes)
    values (${id},${key},'image/jpeg',512)`;
  extraIds.push(id);
  return { id, key };
}

async function auditFor(id: string) {
  return sql<
    { action: string }[]
  >`select action from audit_events where target_id=${id} order by timestamp, id`;
}

async function accountedPublicBytes() {
  const [row] = await sql`select coalesce(sum(file_size_bytes),0)::bigint as bytes
    from media_assets where security_class='PUBLIC_MEDIA'`;
  return Number(row?.bytes);
}

beforeAll(async () => {
  fixture = await seedMediaLibraryFixtures(sql);
  await sql`update media_storage_budget set used_bytes=(select coalesce(sum(file_size_bytes),0)
    from media_assets where security_class='PUBLIC_MEDIA') where id=1`;
});
afterAll(async () => {
  if (fixture) {
    const ids = [...fixture.assets.map(({ id }) => id), ...extraIds];
    if (uploadIds.length) await sql`delete from media_uploads where id in ${sql(uploadIds)}`;
    await fixture.cleanup();
    await sql`delete from audit_events where target_id in ${sql(ids)}`;
    if (extraIds.length) await sql`delete from media_assets where id in ${sql(extraIds)}`;
    await sql`delete from media_deletion_requests where asset_id in ${sql(ids)}`;
    await sql`update media_storage_budget set used_bytes=(select coalesce(sum(file_size_bytes),0)
      from media_assets where security_class='PUBLIC_MEDIA') where id=1`;
  }
  await sql.end();
});

describe("eliminación explícita de medios", () => {
  it("devuelve resultados parciales y muestra dónde se usan las imágenes bloqueadas", async () => {
    const storage = new InMemoryCatalogStorageAdapter();
    const [orphan, home] = fixture.assets;
    const primary = fixture.assets[25]!;
    const uses = await seedHomeImageUses(sql, home!.id, home!.id);
    for (const asset of [orphan!, home!, primary])
      storage.setObject(
        R2_BUCKETS.PUBLIC_MEDIA,
        asset.object_key,
        Buffer.from("image"),
        asset.mime_type
      );
    storage.setObject(
      R2_BUCKETS.PRIVATE_PROOFS,
      fixture.proof.object_key,
      Buffer.from("private"),
      "image/png"
    );
    const before = await readMediaLibrarySummary();
    try {
      expect(
        await deleteLibraryImages(
          [orphan!.id, home!.id, primary.id, fixture.proof.id, orphan!.id.toUpperCase()],
          { storageAdapter: storage }
        )
      ).toEqual([
        { id: orphan!.id, status: "deleted" },
        expect.objectContaining({
          id: home!.id,
          status: "blocked",
          usages: expect.arrayContaining([
            expect.objectContaining({ name: uses.comparison.title, placement: "HOME" }),
            expect.objectContaining({ name: uses.hidden.title, sectionVisible: false }),
            expect.objectContaining({ name: "Vitrina histórica", placement: "HOME" }),
          ]),
        }),
        expect.objectContaining({
          id: primary.id,
          status: "blocked",
          usages: expect.arrayContaining([
            expect.objectContaining({ ownerId: fixture.catalog[0]!.id, placement: "PRIMARY" }),
          ]),
        }),
        { id: fixture.proof.id, status: "unavailable" },
      ]);
      expect(storage.hasObject(R2_BUCKETS.PUBLIC_MEDIA, orphan!.object_key)).toBe(false);
      expect(storage.hasObject(R2_BUCKETS.PUBLIC_MEDIA, home!.object_key)).toBe(true);
      expect(storage.hasObject(R2_BUCKETS.PUBLIC_MEDIA, primary.object_key)).toBe(true);
      expect(storage.hasObject(R2_BUCKETS.PRIVATE_PROOFS, fixture.proof.object_key)).toBe(true);
      expect(await readMediaLibrarySummary()).toMatchObject({
        total: before.total - 1,
        usedBytes: before.usedBytes - orphan!.file_size_bytes,
      });
      expect(
        await listMediaLibraryAction({ search: orphan!.object_key.split("/").at(-1) })
      ).toMatchObject({
        ok: true,
        data: { images: [] },
      });
    } finally {
      await uses.cleanup();
    }
  });

  it("mantiene la intención recuperable después de un fallo parcial en R2 y registra una sola finalización", async () => {
    const asset = await newAsset();
    const storage = new InMemoryCatalogStorageAdapter();
    const keys = [
      asset.key,
      ...[320, 768, "full"].map((width) => `responsive/v1/${width}/${asset.key}.webp`),
    ];
    for (const key of keys)
      storage.setObject(R2_BUCKETS.PUBLIC_MEDIA, key, Buffer.from("image"), "image/jpeg");
    storage.deleteFailures.add(keys[1]!);
    const before = await readMediaLibrarySummary();
    expect(await deleteLibraryImages([asset.id], { storageAdapter: storage })).toEqual([
      { id: asset.id, status: "retry", reason: "storage" },
    ]);
    expect(storage.hasObject(R2_BUCKETS.PUBLIC_MEDIA, asset.key)).toBe(false);
    expect(storage.hasObject(R2_BUCKETS.PUBLIC_MEDIA, keys[1]!)).toBe(true);
    expect(await readMediaLibrarySummary()).toMatchObject({
      usedBytes: before.usedBytes,
      pending: before.pending + 1,
    });
    const search = asset.key.split("/").at(-1);
    expect(await listMediaLibraryAction({ search })).toMatchObject({
      ok: true,
      data: { images: [{ id: asset.id, deletionPending: true, url: null }] },
    });
    expect(await listMediaLibraryAction({ search }, "gallery")).toMatchObject({
      ok: true,
      data: { images: [] },
    });
    expect(await auditFor(asset.id)).toEqual([{ action: "catalog:media:delete_requested" }]);
    storage.deleteFailures.clear();
    expect(await deleteLibraryImages([asset.id], { storageAdapter: storage })).toEqual([
      { id: asset.id, status: "deleted" },
    ]);
    expect(await deleteLibraryImages([asset.id], { storageAdapter: storage })).toEqual([
      { id: asset.id, status: "already-deleted" },
    ]);
    expect(keys.every((key) => !storage.hasObject(R2_BUCKETS.PUBLIC_MEDIA, key))).toBe(true);
    expect(await auditFor(asset.id)).toEqual([
      { action: "catalog:media:delete_requested" },
      { action: "catalog:media:delete" },
    ]);
    expect((await readMediaLibrarySummary()).usedBytes).toBe(await accountedPublicBytes());
  });

  it("espera una asociación concurrente y conserva el archivo si la asignación se confirma primero", async () => {
    const asset = await newAsset();
    const storage = new InMemoryCatalogStorageAdapter();
    const attaching = Promise.withResolvers<void>();
    const commit = Promise.withResolvers<void>();
    const writer = sql.begin(async (tx) => {
      const product = fixture.catalog[1]!;
      await tx`insert into product_media (id,product_id,media_asset_id,placement,display_order)
        values (${randomUUID()},${product.id},${asset.id},'GALLERY',0)`;
      attaching.resolve();
      await commit.promise;
    });
    await attaching.promise;
    const deletion = deleteLibraryImages([asset.id], { storageAdapter: storage });
    try {
      await vi.waitFor(async () => {
        const [waiting] = await sql`select count(*)::int as total from pg_stat_activity
          where wait_event_type='Lock' and query ilike '%from "media_assets"%for update%'`;
        expect(waiting?.total).toBeGreaterThan(0);
      });
    } finally {
      commit.resolve();
      await writer;
    }
    expect(await deletion).toEqual([expect.objectContaining({ status: "blocked", id: asset.id })]);
    expect(await auditFor(asset.id)).toEqual([]);
  });

  it("bloquea una referencia creada durante el borrado y evita reutilizar la identidad tras finalizar", async () => {
    const asset = await newAsset();
    const storage = new InMemoryCatalogStorageAdapter();
    const deleting = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const remove = storage.deleteObject.bind(storage);
    vi.spyOn(storage, "deleteObject").mockImplementation(async (input) => {
      if (input.key === asset.key) {
        deleting.resolve();
        await resume.promise;
      }
      await remove(input);
    });
    const first = deleteLibraryImages([asset.id], { storageAdapter: storage });
    await deleting.promise;
    try {
      const product = fixture.catalog[0]!;
      const variant = fixture.variants[0]!;
      await expect(sql`insert into product_media (id, product_id, media_asset_id, placement, display_order)
        values (${randomUUID()},${product.id},${asset.id},'GALLERY',0)`).rejects.toMatchObject({
        constraint_name: "media_reference_not_deleting",
      });
      await expect(
        sql`update products set pdp_config=${sql.json({
          variants: { [variant.id]: { mediaAssetId: asset.id.toUpperCase() } },
        })} where id=${product.id}`
      ).rejects.toMatchObject({ constraint_name: "media_reference_not_deleting" });
    } finally {
      resume.resolve();
      await first;
    }
    await expect(sql`insert into product_story_revisions (id,product_id,revision_number,status,blocks)
      values (${randomUUID()},${fixture.catalog[0]!.id},1,'DRAFT',
      ${sql.json([{ type: "image_text", payload: { mediaKey: asset.key } }])})`).rejects.toMatchObject(
      {
        constraint_name: "media_reference_not_deleting",
      }
    );
    await expect(sql`insert into media_assets (id,object_key,mime_type,file_size_bytes)
      values (${randomUUID()},${asset.key},'image/jpeg',512)`).rejects.toMatchObject({
      constraint_name: "media_identity_not_deleted",
    });
  });

  it("serializa la finalización concurrente y puede recuperarse si PostgreSQL falla después de R2", async () => {
    const asset = await newAsset();
    const storage = new InMemoryCatalogStorageAdapter();
    storage.setObject(R2_BUCKETS.PUBLIC_MEDIA, asset.key, Buffer.from("image"), "image/jpeg");
    const transaction = vi.fn(db.transaction.bind(db));
    transaction
      .mockImplementationOnce(db.transaction.bind(db))
      .mockRejectedValueOnce(new Error("DB unavailable"));
    const unavailableDatabase = { transaction } as unknown as typeof db;
    expect(
      await deleteLibraryImages([asset.id], {
        database: unavailableDatabase,
        storageAdapter: storage,
      })
    ).toEqual([{ id: asset.id, status: "retry", reason: "database" }]);
    expect(storage.hasObject(R2_BUCKETS.PUBLIC_MEDIA, asset.key)).toBe(false);
    const retries = await Promise.all([
      deleteLibraryImages([asset.id], { storageAdapter: storage }),
      deleteLibraryImages([asset.id], { storageAdapter: storage }),
    ]);
    expect(
      retries
        .flat()
        .map(({ status }) => status)
        .sort()
    ).toEqual(["already-deleted", "deleted"]);
    expect(await auditFor(asset.id)).toHaveLength(2);
    expect((await readMediaLibrarySummary()).usedBytes).toBe(await accountedPublicBytes());
  });

  it("protege una subida con firma todavía utilizable y rechaza usuarios sin permiso", async () => {
    const asset = await newAsset();
    const upload = randomUUID();
    uploadIds.push(upload);
    await sql`insert into media_uploads
      (id,actor_auth_user_id,purpose,object_key,mime_type,declared_size_bytes,status,media_asset_id,expires_at)
      values (${upload},${administrator},'library_image',${asset.key},'image/jpeg',512,'READY',${asset.id},now()+interval '10 minutes')`;
    const storage = new InMemoryCatalogStorageAdapter();
    const remove = vi.spyOn(storage, "deleteObject");
    expect(await deleteLibraryImages([asset.id], { storageAdapter: storage })).toEqual([
      expect.objectContaining({ id: asset.id, status: "retry", reason: "upload" }),
    ]);
    expect(remove).not.toHaveBeenCalled();
    expect(await auditFor(asset.id)).toEqual([]);
    allowed = false;
    try {
      expect(await deleteLibraryImagesAction([asset.id])).toMatchObject({
        ok: false,
        code: "FORBIDDEN",
      });
    } finally {
      allowed = true;
    }
    await sql`update media_uploads set expires_at=now()-interval '2 hours' where id=${upload}`;
    expect(await deleteLibraryImages([asset.id], { storageAdapter: storage })).toEqual([
      { id: asset.id, status: "deleted" },
    ]);
    expect(await sql`select media_asset_id from media_uploads where id=${upload}`).toEqual([
      { media_asset_id: null },
    ]);
  });
});
