CREATE TABLE "media_deletion_requests" (
	"asset_id" uuid PRIMARY KEY NOT NULL,
	"object_key" varchar(500) NOT NULL,
	"requested_by" uuid NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "media_deletion_requests_object_key_unique" UNIQUE("object_key")
);
--> statement-breakpoint
ALTER TABLE "media_deletion_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "media_assets" ADD COLUMN "deletion_requested_at" timestamp with time zone;
--> statement-breakpoint
REVOKE ALL ON TABLE public.media_deletion_requests FROM PUBLIC, anon, authenticated, service_role;
--> statement-breakpoint
-- Shared by the library's reference query and the guards for documents without foreign keys.
CREATE FUNCTION public.media_document_references(document jsonb, source text)
RETURNS SETOF text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public AS $$
  SELECT value #>> '{}' FROM jsonb_path_query(
    document, 'lax $.** ? (@.type() == "object").keyvalue() ? (@.key == "mediaAssetId" || @.key == "posterAssetId" || @.key == "videoAssetId").value ? (@.type() == "string")'
  ) AS asset(value) WHERE source = 'home'
  UNION ALL
  SELECT value #>> '{}' FROM jsonb_path_query(
    document, 'lax $[*].payload.** ? (@.type() == "object").keyvalue() ? (@.key == "mediaKey" || @.key == "posterKey" || @.key == "blueprintMediaKey" || @.key == "videoKey").value ? (@.type() == "string")'
  ) AS asset(value) WHERE source = 'story'
  UNION ALL
  SELECT value #>> '{}' FROM jsonb_path_query(document, 'lax $[*] ? (@.type() == "string")') AS asset(value)
  WHERE source = 'review'
  UNION ALL
  SELECT value #>> '{}' FROM jsonb_path_query(
    document, 'lax $.variants.*.mediaAssetId ? (@.type() == "string")'
  ) AS asset(value) WHERE source = 'variant';
$$;
--> statement-breakpoint
CREATE FUNCTION public.guard_media_references(refs text[], by_key boolean)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE ref text;
DECLARE pending timestamptz;
BEGIN
  FOR ref IN SELECT DISTINCT value FROM unnest(refs) AS value WHERE value IS NOT NULL ORDER BY value
  LOOP
    IF by_key THEN
      SELECT deletion_requested_at INTO pending FROM public.media_assets
      WHERE object_key = ref FOR SHARE;
      IF pending IS NULL AND NOT EXISTS (
        SELECT 1 FROM public.media_deletion_requests WHERE object_key = ref
      ) THEN CONTINUE; END IF;
    ELSE
      IF ref !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN CONTINUE; END IF;
      SELECT deletion_requested_at INTO pending FROM public.media_assets
      WHERE id = ref::uuid FOR SHARE;
      IF pending IS NULL AND NOT EXISTS (
        SELECT 1 FROM public.media_deletion_requests WHERE asset_id = ref::uuid
      ) THEN CONTINUE; END IF;
    END IF;
    RAISE EXCEPTION 'El medio ya no está disponible para asignación.'
      USING ERRCODE = '23514', CONSTRAINT = 'media_reference_not_deleting';
  END LOOP;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.guard_media_reference_column()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE ref text := to_jsonb(NEW)->>TG_ARGV[0];
BEGIN
  IF TG_OP = 'UPDATE' AND ref IS NOT DISTINCT FROM (to_jsonb(OLD)->>TG_ARGV[0]) THEN RETURN NEW; END IF;
  IF ref IS NOT NULL THEN PERFORM public.guard_media_references(ARRAY[ref], false); END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.guard_media_reference_document()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE document jsonb := to_jsonb(NEW)->TG_ARGV[0];
BEGIN
  IF TG_OP = 'UPDATE' AND document IS NOT DISTINCT FROM (to_jsonb(OLD)->TG_ARGV[0]) THEN RETURN NEW; END IF;
  PERFORM public.guard_media_references(
    ARRAY(SELECT public.media_document_references(document, TG_ARGV[1])), TG_ARGV[1] = 'story'
  );
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.guard_media_asset_identity()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.id = OLD.id AND NEW.object_key = OLD.object_key THEN RETURN NEW; END IF;
  -- The deletion service and the offline WebP writer take the same original-object lock.
  PERFORM pg_advisory_xact_lock(hashtextextended('media-delete:' || NEW.object_key, 0));
  IF EXISTS (
    SELECT 1 FROM public.media_deletion_requests
    WHERE asset_id = NEW.id OR object_key = NEW.object_key
  ) THEN
    RAISE EXCEPTION 'La identidad del medio eliminado ya no se puede reutilizar.'
      USING ERRCODE = '23514', CONSTRAINT = 'media_identity_not_deleted';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER media_deletion_asset_identity BEFORE INSERT OR UPDATE OF id, object_key
ON public.media_assets FOR EACH ROW EXECUTE FUNCTION public.guard_media_asset_identity();
--> statement-breakpoint
CREATE TRIGGER media_deletion_product_gallery BEFORE INSERT OR UPDATE OF media_asset_id
ON public.product_media FOR EACH ROW EXECUTE FUNCTION public.guard_media_reference_column('media_asset_id');
--> statement-breakpoint
CREATE TRIGGER media_deletion_product_primary BEFORE INSERT OR UPDATE OF primary_media_id
ON public.products FOR EACH ROW EXECUTE FUNCTION public.guard_media_reference_column('primary_media_id');
--> statement-breakpoint
CREATE TRIGGER media_deletion_brand_logo BEFORE INSERT OR UPDATE OF logo_media_id
ON public.brands FOR EACH ROW EXECUTE FUNCTION public.guard_media_reference_column('logo_media_id');
--> statement-breakpoint
CREATE TRIGGER media_deletion_home_asset BEFORE INSERT OR UPDATE OF media_asset_id
ON public.home_section_media FOR EACH ROW EXECUTE FUNCTION public.guard_media_reference_column('media_asset_id');
--> statement-breakpoint
CREATE TRIGGER media_deletion_home_document BEFORE INSERT OR UPDATE OF content
ON public.home_sections FOR EACH ROW EXECUTE FUNCTION public.guard_media_reference_document('content', 'home');
--> statement-breakpoint
CREATE TRIGGER media_deletion_variant_document BEFORE INSERT OR UPDATE OF pdp_config
ON public.products FOR EACH ROW EXECUTE FUNCTION public.guard_media_reference_document('pdp_config', 'variant');
--> statement-breakpoint
CREATE TRIGGER media_deletion_story_document BEFORE INSERT OR UPDATE OF blocks
ON public.product_story_revisions FOR EACH ROW EXECUTE FUNCTION public.guard_media_reference_document('blocks', 'story');
--> statement-breakpoint
CREATE TRIGGER media_deletion_review_document BEFORE INSERT OR UPDATE OF photo_asset_ids
ON public.product_reviews FOR EACH ROW EXECUTE FUNCTION public.guard_media_reference_document('photo_asset_ids', 'review');
--> statement-breakpoint
CREATE TRIGGER media_deletion_payment_qr BEFORE INSERT OR UPDATE OF qr_media_id
ON public.payment_instruction_versions FOR EACH ROW EXECUTE FUNCTION public.guard_media_reference_column('qr_media_id');
--> statement-breakpoint
CREATE TRIGGER media_deletion_payment_proof BEFORE INSERT OR UPDATE OF proof_media_id
ON public.payment_submissions FOR EACH ROW EXECUTE FUNCTION public.guard_media_reference_column('proof_media_id');
--> statement-breakpoint
CREATE TRIGGER media_deletion_upload_asset BEFORE INSERT OR UPDATE OF media_asset_id
ON public.media_uploads FOR EACH ROW EXECUTE FUNCTION public.guard_media_reference_column('media_asset_id');
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.media_document_references(jsonb, text),
  public.guard_media_references(text[], boolean), public.guard_media_reference_column(),
  public.guard_media_reference_document(), public.guard_media_asset_identity()
FROM PUBLIC, anon, authenticated, service_role;
