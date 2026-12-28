import { z } from "zod";

export const MEDIA_PAGE_SIZE = 24;
export const MEDIA_DELETE_LIMIT = MEDIA_PAGE_SIZE;
export const MEDIA_FORMATS = [
  ["image/webp", "WebP"],
  ["image/jpeg", "JPEG"],
  ["image/png", "PNG"],
  ["image/avif", "AVIF"],
  ["image/gif", "GIF"],
  ["image/svg+xml", "SVG"],
] as const;

const date = z.string().date().optional();
export const mediaListSchema = z
  .object({
    search: z.string().trim().max(160).default(""),
    format: z
      .enum([
        "",
        "image/webp",
        "image/jpeg",
        "image/png",
        "image/avif",
        "image/gif",
        "image/svg+xml",
        "other",
      ])
      .default(""),
    from: date,
    to: date,
    assignment: z.enum(["", "assigned", "unassigned", "pending"]).default(""),
    sort: z.enum(["newest", "oldest", "name", "largest", "smallest"]).default("newest"),
    page: z.number().int().min(1).max(10000).default(1),
  })
  .refine((input) => !input.from || !input.to || input.from <= input.to);

export type MediaListFilters = z.input<typeof mediaListSchema>;
export type MediaLibraryMode = "gallery" | "story" | "blog";

export interface MediaLibraryImage {
  id: string;
  name: string;
  url: string | null;
  mimeType: string;
  size: number;
  width: number | null;
  height: number | null;
  createdAt: string;
  assigned: boolean;
  deletionPending: boolean;
}

export interface MediaLibrarySummary {
  total: number;
  assigned: number;
  pending: number;
  usedBytes: number;
  budgetBytes: number;
}

export interface MediaLibraryPage {
  images: MediaLibraryImage[];
  hasNext: boolean;
}

export interface MediaUsage {
  ownerId: string;
  name: string;
  variantId: string | null;
  variantTitle: string | null;
  placement:
    | "GALLERY"
    | "STORY"
    | "STORY_HISTORY"
    | "BLOG"
    | "PRIMARY"
    | "HOME"
    | "BRAND"
    | "REVIEW"
    | "VARIANT_THUMBNAIL";
  sectionVisible: boolean | null;
}

export const mediaAttachmentSchema = z.discriminatedUnion("placement", [
  z
    .object({
      placement: z.literal("GALLERY"),
      productId: z.string().uuid(),
      variantId: z.string().uuid().nullable(),
      assetIds: z.array(z.string().uuid()).min(1).max(50),
    })
    .strict(),
  z
    .object({
      placement: z.literal("STORY"),
      productId: z.string().uuid(),
      assetIds: z.array(z.string().uuid()).length(1),
    })
    .strict(),
]);

export type MediaAttachmentInput = z.infer<typeof mediaAttachmentSchema>;

export const mediaDeletionSchema = z.array(z.string().uuid()).min(1).max(MEDIA_DELETE_LIMIT);

export type MediaDeletionResult =
  | { id: string; status: "deleted" | "already-deleted" | "unavailable" }
  | { id: string; status: "blocked"; usages: MediaUsage[]; hasMoreUsages: boolean }
  | { id: string; status: "retry"; reason: "storage" | "database" }
  | { id: string; status: "retry"; reason: "upload"; retryAfter: string };

export function getMediaFormat(mimeType: string): string {
  return MEDIA_FORMATS.find(([mime]) => mime === mimeType)?.[1] ?? mimeType;
}
