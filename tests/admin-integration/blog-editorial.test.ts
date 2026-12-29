import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { revalidatePath, revalidateTag } from "next/cache";
import { InMemoryCatalogStorageAdapter } from "@/lib/admin/catalog/media-storage";
import { inspectProductDeletion } from "@/lib/admin/catalog/product-deletion";
import { deleteLibraryImages } from "@/lib/admin/media/library-deletion";
import * as mediaLibrary from "@/lib/admin/media/library-reader";
import { assertLocalDatabaseTarget } from "@/lib/admin/test-target-guard";
import type { PermissionName } from "@/lib/auth/rbac";
import type { BlogDocument } from "@/lib/blog/contract";
import { readBlogEditor, searchBlogProducts } from "@/lib/blog/admin-reader";
import {
  archiveBlogArticle,
  publishBlogArticle,
  readBlogDraft,
  readPublishedBlogArticle,
  saveBlogDraft,
} from "@/lib/blog/service";
import { R2_BUCKETS } from "@/lib/storage/r2-buckets";
import { seedMediaLibraryFixtures } from "../fixtures/admin-media-library";

const auth = vi.hoisted(() => ({ actor: "", permissions: new Set<PermissionName>() }));
vi.mock("@/lib/auth/rbac", () => ({
  requirePermission: async (permission: PermissionName) => {
    if (!auth.permissions.has(permission))
      throw Object.assign(new Error("Sin permiso"), { code: "FORBIDDEN" });
    return { authUserId: auth.actor };
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

const sql = postgres(assertLocalDatabaseTarget(process.env.DATABASE_URL), { max: 5 });
const articleIds: string[] = [];
let fixture: Awaited<ReturnType<typeof seedMediaLibraryFixtures>>;

const command = (articleId: string, expectedVersion: number) => ({
  articleId,
  expectedVersion,
  requestId: randomUUID(),
});

function draft(title: string, document: Partial<BlogDocument> = {}) {
  const id = randomUUID();
  articleIds.push(id);
  return {
    ...command(id, 0),
    slug: "prueba-blog-" + id,
    document: {
      title,
      category: "tecnologia",
      summary: "Resumen de prueba en la base aislada.",
      authorName: "Autor de prueba",
      blocks: [{ type: "paragraph", runs: [{ text: "Contenido aislado." }] }],
      ...document,
    } satisfies Partial<BlogDocument>,
  };
}

async function events(id: string) {
  return sql<{ action: string; metadata: object; request_id: string }[]>`
    select action, metadata, request_id from audit_events
    where target_type='blog_article' and target_id=${id}
    order by timestamp, id`;
}

async function waitForBlockedConnection(pid: number) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const [row] = await sql<
      { blocked: boolean }[]
    >`select cardinality(pg_blocking_pids(${pid})) > 0 as blocked`;
    if (row?.blocked) return;
    await sleep(20);
  }
  throw new Error("La prueba no observó el bloqueo esperado en PostgreSQL.");
}

beforeAll(async () => {
  fixture = await seedMediaLibraryFixtures(sql);
});
beforeEach(() => {
  auth.actor = randomUUID();
  auth.permissions = new Set(["blog:edit", "blog:publish", "catalog:manage"]);
  vi.clearAllMocks();
});
afterAll(async () => {
  try {
    if (articleIds.length) {
      await sql.begin(async (tx) => {
        await tx`delete from audit_events where target_type='blog_article' and target_id = any(${tx.array(articleIds)}::text[])`;
        await tx`update blog_articles set status='DRAFT', first_published_at=null, archived_at=null,
          draft_revision_id=null, published_revision_id=null where id = any(${tx.array(articleIds)}::uuid[])`;
        await tx`delete from blog_revision_media where revision_id in
          (select id from blog_article_revisions where article_id = any(${tx.array(articleIds)}::uuid[]))`;
        await tx`delete from blog_revision_products where revision_id in
          (select id from blog_article_revisions where article_id = any(${tx.array(articleIds)}::uuid[]))`;
        await tx`delete from blog_article_revisions where article_id = any(${tx.array(articleIds)}::uuid[])`;
        await tx`delete from blog_articles where id = any(${tx.array(articleIds)}::uuid[])`;
      });
    }
    if (fixture) await fixture.cleanup();
  } finally {
    await sql.end();
  }
});

describe("ciclo editorial del blog", () => {
  it("separa permisos y protege las cuatro tablas de la Data API", async () => {
    const grants = await sql`select r.name as role, p.name as permission from roles r
      join role_permissions rp on rp.role_id=r.id join permissions p on p.id=rp.permission_id
      where p.name in ('blog:edit','blog:publish') order by role,permission`;
    expect(grants).toEqual([
      { role: "ADMIN_CATALOG", permission: "blog:edit" },
      { role: "SUPER_ADMIN", permission: "blog:edit" },
      { role: "SUPER_ADMIN", permission: "blog:publish" },
    ]);

    const acl = await sql`select c.relrowsecurity,
      has_table_privilege('anon',c.oid,'SELECT') as anon_can_read,
      has_table_privilege('authenticated',c.oid,'INSERT') as session_can_write,
      has_table_privilege('service_role',c.oid,'SELECT') as api_service_can_read
      from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relname in
      ('blog_articles','blog_article_revisions','blog_revision_media','blog_revision_products')`;
    expect(acl).toHaveLength(4);
    expect(
      acl.every(
        (row) =>
          row.relrowsecurity &&
          !row.anon_can_read &&
          !row.session_can_write &&
          !row.api_service_can_read
      )
    ).toBe(true);

    const input = draft("Acceso aislado");
    auth.permissions.clear();
    await expect(saveBlogDraft(input)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(readBlogDraft(input.articleId)).rejects.toMatchObject({ code: "FORBIDDEN" });
    auth.permissions.add("blog:edit");
    const saved = await saveBlogDraft(input);
    await expect(publishBlogArticle(command(saved.articleId, saved.version))).rejects.toMatchObject(
      { code: "FORBIDDEN" }
    );
    await expect(archiveBlogArticle(command(saved.articleId, saved.version))).rejects.toMatchObject(
      { code: "FORBIDDEN" }
    );
    expect(await events(saved.articleId)).toHaveLength(1);
  });

  it("expone solo la revisión publicada y retira el artículo archivado con invalidaciones acotadas", async () => {
    const [product] = fixture.catalog;
    const [variant] = fixture.variants;
    const input = draft("Primera versión", {
      relatedProducts: [{ productId: product!.id, variantId: variant!.id }],
    });
    const saved = await saveBlogDraft(input);
    expect(await readPublishedBlogArticle(input.slug)).toBeNull();
    expect((await readBlogDraft(saved.articleId))?.revision?.title).toBe("Primera versión");
    expect(revalidateTag).not.toHaveBeenCalled();

    const published = await publishBlogArticle(command(saved.articleId, saved.version));
    await expect(
      sql`update blog_article_revisions set title='Edición en sitio' where id=${published.publishedRevisionId}`
    ).rejects.toMatchObject({ code: "23514", constraint_name: "blog_revision_immutable" });
    const first = await readPublishedBlogArticle(input.slug);
    expect(first).toMatchObject({
      title: "Primera versión",
      relatedProducts: [{ productId: product!.id, variantId: variant!.id }],
    });
    expect(first).not.toHaveProperty("createdBy");
    expect(first?.firstPublishedAt).toEqual(first?.updatedAt);

    const edited = await saveBlogDraft({
      ...input,
      ...command(input.articleId, published.version),
      document: { ...input.document, title: "Segunda versión", category: "reviews" },
    });
    expect((await readPublishedBlogArticle(input.slug))?.title).toBe("Primera versión");
    expect((await readBlogDraft(saved.articleId))?.revision?.title).toBe("Segunda versión");
    vi.clearAllMocks();

    const replacement = await publishBlogArticle(command(saved.articleId, edited.version));
    expect(await readPublishedBlogArticle(input.slug)).toMatchObject({
      title: "Segunda versión",
      firstPublishedAt: first?.firstPublishedAt,
      category: "reviews",
    });
    expect(revalidatePath).toHaveBeenCalledWith("/blog/categoria/tecnologia");
    expect(revalidatePath).toHaveBeenCalledWith("/blog/categoria/reviews");
    vi.clearAllMocks();

    const archive = command(saved.articleId, replacement.version);
    const archived = await archiveBlogArticle(archive);
    expect(await readPublishedBlogArticle(input.slug)).toBeNull();
    expect((await readBlogDraft(saved.articleId))?.article).toMatchObject({
      status: "ARCHIVED",
      publishedRevisionId: replacement.publishedRevisionId,
    });
    expect(vi.mocked(revalidateTag).mock.calls).toEqual([
      ["blog:article:" + input.slug, { expire: 0 }],
      ["blog:index", { expire: 0 }],
      ["blog:sitemap", { expire: 0 }],
      ["blog:category:reviews", { expire: 0 }],
    ]);
    expect(vi.mocked(revalidatePath).mock.calls.map(([path]) => path)).toEqual([
      "/blog/" + input.slug,
      "/blog",
      "/blog/categoria/reviews",
      "/sitemap.xml",
    ]);
    expect(await archiveBlogArticle(archive)).toEqual(archived);
    const audit = await events(saved.articleId);
    expect(audit.map(({ action }) => action)).toEqual([
      "blog:draft:save",
      "blog:publish",
      "blog:draft:save",
      "blog:publish",
      "blog:archive",
    ]);
    expect(JSON.stringify(audit)).not.toContain("Contenido aislado");
  });

  it("serializa guardados y reintentos, y un reintento cambiado no duplica auditoría", async () => {
    const input = draft("Inicio");
    const [initial, replay] = await Promise.all([saveBlogDraft(input), saveBlogDraft(input)]);
    expect(initial).toEqual(replay);
    const edits = ["A", "B"].map((title) =>
      saveBlogDraft({
        ...input,
        ...command(initial.articleId, initial.version),
        document: { ...input.document, title },
      })
    );
    const results = await Promise.allSettled(edits);
    const committed = results.find((r) => r.status === "fulfilled");
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({
      reason: { code: "STALE_WRITE" },
    });
    if (!committed) throw Error("No se guardó una revisión.");
    const publish = command(initial.articleId, committed.value.version);
    const [outcome, replayedPublication] = await Promise.all([
      publishBlogArticle(publish),
      publishBlogArticle(publish),
    ]);
    expect(outcome).toEqual(replayedPublication);
    await expect(
      archiveBlogArticle({ ...publish, expectedVersion: outcome.version })
    ).rejects.toMatchObject({ code: "REQUEST_CONFLICT" });
    expect(await events(initial.articleId)).toHaveLength(3);
  });

  it("rechaza el mismo slug en dos artículos y bloquea cambios de slug tras publicar", async () => {
    const input = draft("Slug de prueba");
    const second = draft("Segundo artículo");
    const [newArticle, collision] = await Promise.allSettled([
      saveBlogDraft(input),
      saveBlogDraft({ ...second, slug: input.slug }),
    ]);
    const results = [newArticle, collision];
    const committed = results.find((r) => r.status === "fulfilled");
    if (!committed) throw Error("No se reservó el slug.");
    expect(results.find((r) => r.status === "rejected")).toMatchObject({
      reason: { code: "SLUG_IN_USE" },
    });
    const published = await publishBlogArticle(
      command(committed.value.articleId, committed.value.version)
    );
    await expect(
      saveBlogDraft({
        ...input,
        ...command(published.articleId, published.version),
        slug: second.slug,
      })
    ).rejects.toMatchObject({ code: "SLUG_LOCKED" });
  });

  it("revierte la publicación completa si falla la auditoría", async () => {
    const input = draft("Prueba atómica");
    const saved = await saveBlogDraft(input);
    await sql`create function public.blog_test_reject_audit() returns trigger language plpgsql as $$
    begin if NEW.action = 'blog:publish' then raise exception 'Fallo de auditoría de prueba'; end if; return NEW; end; $$`;
    try {
      await sql`create trigger blog_test_reject_audit before insert on audit_events
        for each row execute function public.blog_test_reject_audit()`;
      const publication = command(saved.articleId, saved.version);
      await expect(publishBlogArticle(publication)).rejects.toThrow();
      expect(await readPublishedBlogArticle(input.slug)).toBeNull();
      expect((await readBlogDraft(saved.articleId))?.revision?.publishedAt).toBeNull();
      expect((await readBlogDraft(saved.articleId))?.article.version).toBe(saved.version);
      expect(await events(saved.articleId)).toHaveLength(1);
      expect(revalidateTag).not.toHaveBeenCalled();
      await sql`drop trigger blog_test_reject_audit on audit_events`;
      expect(await publishBlogArticle(publication)).toMatchObject({ status: "PUBLISHED" });
    } finally {
      await sql`drop trigger if exists blog_test_reject_audit on audit_events`;
      await sql`drop function public.blog_test_reject_audit()`;
    }
  });

  it("valida variantes y medios privados antes de guardar, sin dejar filas parciales", async () => {
    const [first] = fixture.catalog;
    const [, other] = fixture.variants;
    for (const document of [
      { relatedProducts: [{ productId: first!.id, variantId: other!.id }] },
      { cover: { assetId: fixture.proof.id, alt: "Comprobante ficticio" } },
    ]) {
      const input = draft("Borrador inválido", document);
      await expect(saveBlogDraft(input)).rejects.toMatchObject({ code: "INVALID_REFERENCE" });
      expect(await readBlogDraft(input.articleId)).toBeNull();
      expect(await events(input.articleId)).toHaveLength(0);
    }
  });

  it("conserva una referencia editorial al archivar un producto y bloquea su eliminación definitiva", async () => {
    const product = fixture.catalog[1]!;
    const variant = fixture.variants[1]!;
    const input = draft("Artículo con producto relacionado", {
      relatedProducts: [{ productId: product.id, variantId: variant.id }],
    });
    const saved = await saveBlogDraft(input);
    await publishBlogArticle(command(saved.articleId, saved.version));
    expect(await searchBlogProducts(variant.sku)).toEqual([
      expect.objectContaining({ id: product.id, visibleInCatalog: true }),
    ]);
    try {
      await sql`update products set status='ARCHIVED' where id=${product.id}`;
      expect(await searchBlogProducts(variant.sku)).toEqual([]);
      expect((await readBlogEditor(saved.articleId))?.products).toEqual([
        expect.objectContaining({ id: product.id, status: "ARCHIVED", visibleInCatalog: false }),
      ]);
      const dependency = (await inspectProductDeletion(product)).error;
      expect(dependency).toMatchObject({ code: "PRODUCT_DELETE_BLOCKED" });
      expect(dependency?.message).toContain("revisión del blog");
      await expect(sql`delete from products where id=${product.id}`).rejects.toMatchObject({
        code: "23503",
      });
      expect((await readPublishedBlogArticle(input.slug))?.relatedProducts).toEqual([
        { productId: product.id, variantId: variant.id },
      ]);
    } finally {
      await sql`update products set status='PUBLISHED' where id=${product.id}`;
    }
  });

  it("protege portada e imágenes de un borrador con el flujo actual y con la lectura del Worker de respaldo", async () => {
    const [cover, inline] = fixture.assets;
    const input = draft("Medios de prueba", {
      cover: { assetId: cover!.id, alt: "Portada de prueba" },
      blocks: [
        { type: "paragraph", runs: [{ text: "Contenido aislado." }] },
        { type: "image", image: { assetId: inline!.id, alt: "Imagen de prueba" } },
      ],
    });
    const saved = await saveBlogDraft(input);
    const storage = new InMemoryCatalogStorageAdapter();
    for (const media of [cover!, inline!]) {
      storage.setObject(
        R2_BUCKETS.PUBLIC_MEDIA,
        media.object_key,
        Buffer.from("imagen"),
        media.mime_type
      );
      expect(await mediaLibrary.readMediaUsage(media.id, 1)).toMatchObject({
        items: [{ ownerId: saved.articleId, name: "Medios de prueba", placement: "BLOG" }],
      });
    }
    const remove = vi.spyOn(storage, "deleteObject");
    const ids = [cover!.id, inline!.id];
    expect(
      (await deleteLibraryImages(ids, { storageAdapter: storage })).map((x) => x.status)
    ).toEqual(["blocked", "blocked"]);

    // The backup uses the same claim transaction but its usage query has no BLOG branch.
    const legacy = vi
      .spyOn(mediaLibrary, "readMediaUsage")
      .mockResolvedValue({ items: [], hasNext: false });
    try {
      expect(
        (await deleteLibraryImages(ids, { storageAdapter: storage })).map((x) => x.status)
      ).toEqual(["retry", "retry"]);
    } finally {
      legacy.mockRestore();
    }
    expect(remove).not.toHaveBeenCalled();
    expect(
      await sql`select asset_id from media_deletion_requests where asset_id in ${sql(ids)}`
    ).toEqual([]);
    expect(
      await sql`select id from media_assets where id in ${sql(ids)} and deletion_requested_at is null`
    ).toHaveLength(2);
    for (const media of [cover!, inline!]) {
      expect(storage.hasObject(R2_BUCKETS.PUBLIC_MEDIA, media.object_key)).toBe(true);
    }
  });

  it("serializa una referencia contra un borrado que ya tomó el bloqueo del medio", async () => {
    const asset = fixture.assets[4]!;
    const saved = await saveBlogDraft(draft("Concurrencia de Multimedia"));
    const client = await sql.reserve();
    let locked!: () => void;
    const onLock = new Promise<void>((resolve) => {
      locked = resolve;
    });
    let release!: () => void;
    const canCommit = new Promise<void>((resolve) => {
      release = resolve;
    });
    const claiming = sql.begin(async (tx) => {
      await tx`update media_assets set deletion_requested_at=now() where id=${asset.id}`;
      locked();
      await canCommit;
    });
    try {
      await Promise.race([onLock, claiming]);
      const [session] = await client<{ pid: number }[]>`select pg_backend_pid() as pid`;
      const reference = client`insert into blog_revision_media (revision_id,media_asset_id)
        values (${saved.draftRevisionId},${asset.id})`
        .execute()
        .then(
          () => null,
          (error: unknown) => error
        );
      await waitForBlockedConnection(session!.pid);
      release();
      await claiming;
      client.release();
      expect(await reference).toMatchObject({
        code: "23514",
        constraint_name: "blog_image_reference_available",
      });
    } finally {
      release();
      await claiming;
      await sql`update media_assets set deletion_requested_at=null where id=${asset.id}`;
    }
  });

  it("impide que un borrado en espera avance cuando la referencia se confirma primero", async () => {
    const asset = fixture.assets[5]!;
    const saved = await saveBlogDraft(draft("Protección simultánea"));
    const client = await sql.reserve();
    let locked!: () => void;
    const onLock = new Promise<void>((resolve) => {
      locked = resolve;
    });
    let release!: () => void;
    const canCommit = new Promise<void>((resolve) => {
      release = resolve;
    });
    const linking = sql.begin(async (tx) => {
      await tx`insert into blog_revision_media (revision_id,media_asset_id)
        values (${saved.draftRevisionId},${asset.id})`;
      locked();
      await canCommit;
    });
    try {
      await Promise.race([onLock, linking]);
      const [session] = await client<{ pid: number }[]>`select pg_backend_pid() as pid`;
      const removal =
        client`update media_assets set deletion_requested_at=now() where id=${asset.id}`
          .execute()
          .then(
            () => null,
            (error: unknown) => error
          );
      await waitForBlockedConnection(session!.pid);
      release();
      await linking;
      client.release();
      expect(await removal).toMatchObject({
        code: "23514",
        constraint_name: "blog_image_reference_in_use",
      });
    } finally {
      release();
      await linking;
    }
  });
});
