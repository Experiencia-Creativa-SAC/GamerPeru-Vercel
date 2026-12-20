import "server-only";
import { and, eq, isNull, lt } from "drizzle-orm";
import { db } from "@/db";
import { mediaAssets } from "@/db/schema";
import { assignedMedia, assignedMediaId, reusableLibraryAsset } from "./references";

/** Reports unused registered public assets after the grace period. It never removes them. */
export async function listUnreferencedAssets(olderThanDays = 30) {
  const cutoff = new Date(Date.now() - Math.max(0, olderThanDays) * 86400_000);
  return db
    .select({
      id: mediaAssets.id,
      objectKey: mediaAssets.objectKey,
      fileSizeBytes: mediaAssets.fileSizeBytes,
      createdAt: mediaAssets.createdAt,
    })
    .from(mediaAssets)
    .leftJoin(assignedMedia, eq(assignedMediaId, mediaAssets.id))
    .where(and(reusableLibraryAsset, lt(mediaAssets.createdAt, cutoff), isNull(assignedMediaId)));
}
