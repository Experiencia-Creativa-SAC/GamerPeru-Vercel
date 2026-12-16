import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { mediaAssets, paymentInstructionVersions, paymentSubmissions } from "@/db/schema";
/** Exclude payment files even if an older record has an inconsistent security class. */
export const libraryPublicAsset = and(
  eq(mediaAssets.securityClass, "PUBLIC_MEDIA"),
  sql`NOT EXISTS (
    SELECT 1 FROM ${paymentInstructionVersions}
    WHERE ${paymentInstructionVersions.qrMediaId} = ${mediaAssets.id}
  )`,
  sql`NOT EXISTS (
    SELECT 1 FROM ${paymentSubmissions}
    WHERE ${paymentSubmissions.proofMediaId} = ${mediaAssets.id}
  )`
);

/**
 * Canonical persisted uses for both the library and the read-only orphan report.
 * The JSON branches retain legacy and historical uses. Compare stored ids as text so a
 * malformed historical payload cannot cause a UUID cast failure or hide the library.
 */
export const mediaReferences = sql`
  SELECT pm.media_asset_id AS asset_id, pm.placement::text AS placement,
         pm.product_id AS owner_id, pm.variant_id
    FROM product_media pm
  UNION ALL
  SELECT p.primary_media_id, 'PRIMARY', p.id, NULL::uuid
    FROM products p WHERE p.primary_media_id IS NOT NULL
  UNION ALL
  SELECT b.logo_media_id, 'BRAND', b.id, NULL::uuid
    FROM brands b WHERE b.logo_media_id IS NOT NULL
  UNION ALL
  SELECT hm.media_asset_id, 'HOME', hm.section_id, NULL::uuid
    FROM home_section_media hm
  UNION ALL
  SELECT p.primary_media_id, 'HOME', hp.section_id, NULL::uuid
    FROM home_section_products hp JOIN products p ON p.id = hp.product_id
    WHERE p.primary_media_id IS NOT NULL
  UNION ALL
  SELECT a.id, 'HOME', h.id, NULL::uuid
    FROM home_sections h
    CROSS JOIN LATERAL jsonb_path_query(
      h.content,
      'lax $.** ? (@.type() == "object").keyvalue() ? (@.key == "mediaAssetId" || @.key == "posterAssetId" || @.key == "videoAssetId").value ? (@.type() == "string")'
    ) AS asset(value)
    JOIN media_assets a ON a.id::text = lower(asset.value #>> '{}')
  UNION ALL
  SELECT a.id, 'REVIEW', r.product_id, NULL::uuid
    FROM product_reviews r
    CROSS JOIN LATERAL jsonb_array_elements_text(r.photo_asset_ids) AS photo(id)
    JOIN media_assets a ON a.id::text = lower(photo.id)
  UNION ALL
  SELECT a.id, CASE WHEN revision.status = 'ARCHIVED' THEN 'STORY_HISTORY' ELSE 'STORY' END,
         revision.product_id, NULL::uuid
    FROM product_story_revisions revision
    CROSS JOIN LATERAL jsonb_path_query(
      revision.blocks,
      'lax $[*].payload.** ? (@.type() == "object").keyvalue() ? (@.key == "mediaKey" || @.key == "posterKey" || @.key == "blueprintMediaKey" || @.key == "videoKey").value ? (@.type() == "string")'
    ) AS asset(value)
    JOIN media_assets a ON a.object_key = (asset.value #>> '{}')
  UNION ALL
  SELECT a.id, 'VARIANT_THUMBNAIL', p.id, v.id
    FROM products p
    CROSS JOIN LATERAL jsonb_each(
      CASE WHEN jsonb_typeof(p.pdp_config->'variants') = 'object'
        THEN p.pdp_config->'variants' ELSE '{}'::jsonb END
    ) AS presentation(variant, config)
    JOIN product_variants v ON v.id::text = lower(presentation.variant) AND v.product_id = p.id
    JOIN media_assets a ON a.id::text = lower(presentation.config->>'mediaAssetId')
`;

export const assignedMedia = sql`
  (SELECT DISTINCT asset_id FROM (${mediaReferences}) AS media_references) AS assigned_media
`;
export const assignedMediaId = sql<string | null>`assigned_media.asset_id`;
