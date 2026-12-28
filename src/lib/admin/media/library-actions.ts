"use server";

import { z } from "zod";
import { requirePermission } from "@/lib/auth/rbac";
import { mapDomainErrorToUi } from "@/lib/admin/catalog/error-mapping";
import { revalidateStorefrontCatalog } from "@/lib/catalog/catalog-cache";
import { attachLibraryImages } from "./library-attachment";
import { deleteLibraryImages } from "./library-deletion";
import {
  mediaAttachmentSchema,
  mediaDeletionSchema,
  mediaListSchema,
  type MediaAttachmentInput,
  type MediaLibraryMode,
  type MediaListFilters,
} from "./library-contract";
import { readMediaLibrary, readMediaLibrarySummary, readMediaUsage } from "./library-reader";

export async function listMediaLibraryAction(input: MediaListFilters, mode?: MediaLibraryMode) {
  try {
    const parsed = mediaListSchema.safeParse(input);
    if (
      !parsed.success ||
      (mode !== undefined && mode !== "gallery" && mode !== "story" && mode !== "blog")
    )
      return { ok: false as const, error: "Revisa los filtros y el intervalo de fechas." };
    await requirePermission(mode === "blog" ? "blog:edit" : "catalog:manage");
    return { ok: true as const, data: await readMediaLibrary(parsed.data, mode) };
  } catch (error) {
    return { ok: false as const, ...mapDomainErrorToUi(error) };
  }
}

export async function listMediaUsageAction(id: string, page: number) {
  try {
    await requirePermission("catalog:manage");
    const parsed = z
      .tuple([z.string().uuid(), z.number().int().min(1).max(10000)])
      .safeParse([id, page]);
    if (!parsed.success) return { ok: false as const, error: "La consulta de usos no es válida." };
    return { ok: true as const, data: await readMediaUsage(...parsed.data) };
  } catch (error) {
    return { ok: false as const, ...mapDomainErrorToUi(error) };
  }
}

export async function readMediaLibrarySummaryAction() {
  try {
    await requirePermission("catalog:manage");
    return { ok: true as const, data: await readMediaLibrarySummary() };
  } catch (error) {
    return { ok: false as const, ...mapDomainErrorToUi(error) };
  }
}

export async function deleteLibraryImagesAction(ids: string[]) {
  try {
    const parsed = mediaDeletionSchema.safeParse(ids);
    if (!parsed.success)
      return { ok: false as const, error: "La selección de imágenes no es válida." };
    return { ok: true as const, data: await deleteLibraryImages(parsed.data) };
  } catch (error) {
    return { ok: false as const, ...mapDomainErrorToUi(error) };
  }
}

export async function attachLibraryImagesAction(input: MediaAttachmentInput) {
  try {
    const parsed = mediaAttachmentSchema.safeParse(input);
    if (!parsed.success)
      return { ok: false as const, error: "La selección de imágenes no es válida." };
    const result = await attachLibraryImages(parsed.data);
    if (
      parsed.data.placement === "GALLERY" &&
      result.linked &&
      result.productStatus === "PUBLISHED"
    )
      revalidateStorefrontCatalog();
    return { ok: true as const, data: result };
  } catch (error) {
    return { ok: false as const, ...mapDomainErrorToUi(error) };
  }
}
