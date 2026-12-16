import "server-only";
import { db } from "@/db";
import { auditEvents } from "@/db/schema";
import type { VerifiedAuthContextReady } from "@/lib/auth/rbac";
import { CatalogDomainError } from "@/lib/admin/catalog/types";
import {
  registerDirectUploadAsset,
  requestDirectUpload,
  verifyDirectUpload,
  type DirectUploadOptions,
} from "./direct-upload-service";
import { completeUpload, setUploadAsset } from "./upload-ledger";

type Options = DirectUploadOptions & { authContext: VerifiedAuthContextReady };

function uploader({ authContext }: Options) {
  if (authContext.status !== "READY" || !authContext.permissions.has("catalog:manage"))
    throw new CatalogDomainError("No puedes gestionar archivos multimedia.", "FORBIDDEN", 403);
  return authContext.authUserId;
}

export async function requestLibraryUpload(
  input: { fileName?: string; mimeType: string; fileSizeBytes: number },
  options: Options
) {
  return requestDirectUpload(
    {
      ...input,
      purpose: "library_image",
      keyPrefix: "library/images",
      actorId: uploader(options),
      subjectId: null,
    },
    options
  );
}

export async function confirmLibraryUpload(input: { uploadId: string }, options: Options) {
  const actorId = uploader(options);
  const token = await verifyDirectUpload({ ...input, purpose: "library_image", actorId }, options);
  return (options.database ?? db).transaction(async (tx) => {
    await completeUpload(tx, token.id, actorId);
    const { asset, created } = await registerDirectUploadAsset(tx, token);
    await setUploadAsset(tx, token.id, asset);
    if (created) {
      await tx.insert(auditEvents).values({
        actorType: "ADMIN",
        actorId,
        action: "catalog:media:upload",
        targetType: "media_asset",
        targetId: asset.id,
        metadata: {
          purpose: token.purpose,
          object_key: asset.objectKey,
          file_size_bytes: asset.fileSizeBytes,
        },
      });
    }
    return {
      mediaAssetId: asset.id,
      objectKey: asset.objectKey,
      mimeType: asset.mimeType,
      width: asset.width,
      height: asset.height,
      mediaType: asset.mediaType,
    };
  });
}
