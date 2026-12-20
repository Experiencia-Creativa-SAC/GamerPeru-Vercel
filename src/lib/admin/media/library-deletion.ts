import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  auditEvents,
  mediaAssets,
  mediaDeletionRequests,
  mediaStorageBudget,
  mediaUploads,
} from "@/db/schema";
import { requirePermission } from "@/lib/auth/rbac";
import {
  getDefaultCatalogStorageAdapter,
  type CatalogStorageAdapter,
} from "@/lib/admin/catalog/media-storage";
import { logger } from "@/lib/logger";
import { R2_BUCKETS } from "@/lib/storage/r2-buckets";
import type { MediaDeletionResult } from "./library-contract";
import { readMediaUsage } from "./library-reader";
import { libraryPublicAsset } from "./references";

const DELETE_PARALLELISM = 4;
// A PUT started before its signature expired may still be in flight. Use the same grace as
// stale-upload cleanup before an original key can be deleted.
const UPLOAD_GRACE_MS = 60 * 60 * 1000;

function safeOriginalKey(key: string) {
  return (
    key === key.trim() &&
    !/[\\?#:\x00-\x1f\x7f]/.test(key) &&
    !/^(?:payment-proofs|payment-media|private|db-backups|responsive)(?:\/|$)/i.test(key) &&
    key.split("/").every((segment) => segment && !/^(?:\.|%2e){1,2}$/i.test(segment))
  );
}

function storedCopies(key: string) {
  if (!/^(?:products|catalog)\/.+\.(?:webp|jpe?g|png)$/i.test(key)) return [key];
  return [...[320, 768, "full"].map((width) => `responsive/v1/${width}/${key}.webp`), key];
}

async function claimDeletion(database: typeof db, id: string, actor: string) {
  return database.transaction(async (tx) => {
    const [locked] = await tx
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.id, id))
      .for("update");
    if (!locked) {
      const [previous] = await tx
        .select({ completedAt: mediaDeletionRequests.completedAt })
        .from(mediaDeletionRequests)
        .where(eq(mediaDeletionRequests.assetId, id));
      return { id, status: previous?.completedAt ? "already-deleted" : "unavailable" } as const;
    }
    const [asset] = await tx
      .select({ key: mediaAssets.objectKey })
      .from(mediaAssets)
      .where(and(eq(mediaAssets.id, id), eq(mediaAssets.mediaType, "IMAGE"), libraryPublicAsset));
    if (!asset || !safeOriginalKey(asset.key)) return { id, status: "unavailable" } as const;

    // Read after taking the row lock. All persisted reference writers take a conflicting
    // lock through the database guards, including historical JSON references.
    const { items, hasNext } = await readMediaUsage(id, 1, tx);
    if (items.length)
      return { id, status: "blocked", usages: items, hasMoreUsages: hasNext } as const;

    if (!locked.deletionRequestedAt) {
      const [upload] = await tx
        .select({ expiresAt: mediaUploads.expiresAt })
        .from(mediaUploads)
        .where(eq(mediaUploads.objectKey, asset.key));
      if (upload && upload.expiresAt.getTime() + UPLOAD_GRACE_MS > Date.now()) {
        return {
          id,
          status: "retry",
          reason: "upload",
          retryAfter: new Date(upload.expiresAt.getTime() + UPLOAD_GRACE_MS).toISOString(),
        } as const;
      }
      // The offline WebP publisher holds this key only while it writes to R2.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended('media-delete:' || ${asset.key}, 0))`
      );
      await tx
        .insert(mediaDeletionRequests)
        .values({ assetId: id, objectKey: asset.key, requestedBy: actor });
      await tx
        .update(mediaAssets)
        .set({ deletionRequestedAt: new Date() })
        .where(eq(mediaAssets.id, id));
      await tx.insert(auditEvents).values({
        actorType: "ADMIN",
        actorId: actor,
        action: "catalog:media:delete_requested",
        targetType: "media_asset",
        targetId: id,
        metadata: { object_key: asset.key },
      });
    }
    return { id, status: "ready", key: asset.key } as const;
  });
}

async function finishDeletion(database: typeof db, id: string, actor: string) {
  return database.transaction(async (tx) => {
    const [request] = await tx
      .select()
      .from(mediaDeletionRequests)
      .where(eq(mediaDeletionRequests.assetId, id))
      .for("update");
    if (!request) throw new Error("No se encontró la solicitud de eliminación.");
    if (request.completedAt) return "already-deleted" as const;

    // Account only successful deletions. Serialize with upload accounting before summing
    // the live public records so historical rows and concurrent uploads are counted correctly.
    const [budget] = await tx
      .select({ id: mediaStorageBudget.id })
      .from(mediaStorageBudget)
      .where(eq(mediaStorageBudget.id, 1))
      .for("update");
    if (!budget) throw new Error("No se encontró el presupuesto de medios.");
    const [removed] = await tx
      .delete(mediaAssets)
      .where(and(eq(mediaAssets.id, id), eq(mediaAssets.objectKey, request.objectKey)))
      .returning({ size: mediaAssets.fileSizeBytes });
    if (!removed) throw new Error("No se pudo finalizar el registro del medio.");
    await tx
      .update(mediaStorageBudget)
      .set({
        usedBytes: sql`(SELECT coalesce(sum(file_size_bytes), 0) FROM media_assets WHERE security_class = 'PUBLIC_MEDIA')`,
        updatedAt: new Date(),
      })
      .where(eq(mediaStorageBudget.id, budget.id));
    await tx
      .update(mediaDeletionRequests)
      .set({ completedAt: new Date() })
      .where(eq(mediaDeletionRequests.assetId, id));
    await tx.insert(auditEvents).values({
      actorType: "ADMIN",
      actorId: actor,
      action: "catalog:media:delete",
      targetType: "media_asset",
      targetId: id,
      metadata: {
        object_key: request.objectKey,
        bytes: removed.size,
        requested_by: request.requestedBy,
      },
    });
    return "deleted" as const;
  });
}

export async function deleteLibraryImages(
  ids: readonly string[],
  options: { database?: typeof db; storageAdapter?: CatalogStorageAdapter } = {}
): Promise<MediaDeletionResult[]> {
  const { authUserId } = await requirePermission("catalog:manage");
  const database = options.database ?? db;
  const bucket = R2_BUCKETS.PUBLIC_MEDIA;
  const selection = [...new Set(ids.map((id) => id.toLowerCase()))];
  const privateBuckets = [
    R2_BUCKETS.PRIVATE_PROOFS,
    R2_BUCKETS.PRIVATE_PAYMENT_MEDIA,
    R2_BUCKETS.DB_BACKUPS,
  ];
  if (!bucket || privateBuckets.includes(bucket)) {
    logger.warn({ event: "media_library_delete_invalid_bucket" });
    return selection.map((id) => ({ id, status: "retry", reason: "storage" }));
  }
  const results: MediaDeletionResult[] = [];

  async function remove(id: string): Promise<MediaDeletionResult> {
    try {
      const claim = await claimDeletion(database, id, authUserId);
      if (claim.status !== "ready") return claim;
      try {
        const storage = options.storageAdapter ?? getDefaultCatalogStorageAdapter();
        const copies = await Promise.allSettled(
          storedCopies(claim.key).map(async (key) => storage.deleteObject({ bucket, key }))
        );
        if (copies.some(({ status }) => status === "rejected"))
          throw new Error("Una o más copias siguen pendientes.");
      } catch {
        logger.warn({ event: "media_library_delete_storage_pending", assetId: id });
        return { id, status: "retry", reason: "storage" };
      }
      return { id, status: await finishDeletion(database, id, authUserId) };
    } catch {
      logger.warn({ event: "media_library_delete_database_pending", assetId: id });
      return { id, status: "retry", reason: "database" };
    }
  }

  for (let start = 0; start < selection.length; start += DELETE_PARALLELISM)
    results.push(
      ...(await Promise.all(selection.slice(start, start + DELETE_PARALLELISM).map(remove)))
    );
  return results;
}
