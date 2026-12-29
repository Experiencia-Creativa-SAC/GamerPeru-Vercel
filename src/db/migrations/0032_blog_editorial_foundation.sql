CREATE TYPE "public"."blog_category" AS ENUM('guias-de-compra', 'reviews', 'comparativas', 'tecnologia', 'gaming-competitivo');--> statement-breakpoint
CREATE TABLE "blog_article_revisions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"article_id" uuid NOT NULL,
	"revision_number" integer NOT NULL,
	"title" varchar(160) NOT NULL,
	"summary" varchar(320) NOT NULL,
	"category" "blog_category" NOT NULL,
	"author_name" varchar(120) NOT NULL,
	"author_url" varchar(2048),
	"cover_media_id" uuid,
	"cover_alt" varchar(255),
	"cover_caption" varchar(240),
	"seo_title" varchar(160),
	"seo_description" varchar(320),
	"featured_position" integer,
	"blocks" jsonb NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone,
	CONSTRAINT "blog_revisions_article_number_unique" UNIQUE("article_id","revision_number"),
	CONSTRAINT "blog_revisions_article_id_unique" UNIQUE("article_id","id"),
	CONSTRAINT "blog_revisions_number_check" CHECK ("blog_article_revisions"."revision_number" > 0),
	CONSTRAINT "blog_revisions_blocks_check" CHECK (jsonb_typeof("blog_article_revisions"."blocks") = 'array'),
	CONSTRAINT "blog_revisions_cover_check" CHECK (
      ("blog_article_revisions"."cover_media_id" IS NULL AND "blog_article_revisions"."cover_alt" IS NULL AND "blog_article_revisions"."cover_caption" IS NULL)
      OR ("blog_article_revisions"."cover_media_id" IS NOT NULL AND "blog_article_revisions"."cover_alt" IS NOT NULL AND length(trim("blog_article_revisions"."cover_alt")) > 0)
    ),
	CONSTRAINT "blog_revisions_featured_check" CHECK ("blog_article_revisions"."featured_position" IS NULL OR "blog_article_revisions"."featured_position" BETWEEN 1 AND 100)
);
--> statement-breakpoint
ALTER TABLE "blog_article_revisions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "blog_articles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"slug" varchar(120) NOT NULL,
	"status" "catalog_status" DEFAULT 'DRAFT' NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"draft_revision_id" uuid,
	"published_revision_id" uuid,
	"first_published_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "blog_articles_slug_unique" UNIQUE("slug"),
	CONSTRAINT "blog_articles_slug_check" CHECK ("blog_articles"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND "blog_articles"."slug" NOT IN ('buscar', 'categoria')),
	CONSTRAINT "blog_articles_version_check" CHECK ("blog_articles"."version" >= 0),
	CONSTRAINT "blog_articles_lifecycle_check" CHECK (
        ("blog_articles"."published_revision_id" IS NULL) = ("blog_articles"."first_published_at" IS NULL)
        AND ("blog_articles"."status" <> 'PUBLISHED' OR "blog_articles"."published_revision_id" IS NOT NULL)
        AND ("blog_articles"."status" <> 'DRAFT' OR "blog_articles"."published_revision_id" IS NULL)
        AND ("blog_articles"."status" = 'ARCHIVED') = ("blog_articles"."archived_at" IS NOT NULL)
        AND ("blog_articles"."draft_revision_id" IS NULL OR "blog_articles"."draft_revision_id" IS DISTINCT FROM "blog_articles"."published_revision_id")
      )
);
--> statement-breakpoint
ALTER TABLE "blog_articles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "blog_revision_media" (
	"revision_id" uuid NOT NULL,
	"media_asset_id" uuid NOT NULL,
	CONSTRAINT "blog_revision_media_revision_id_media_asset_id_pk" PRIMARY KEY("revision_id","media_asset_id")
);
--> statement-breakpoint
ALTER TABLE "blog_revision_media" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "blog_revision_products" (
	"revision_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"placement" varchar(12) NOT NULL,
	"product_id" uuid NOT NULL,
	"variant_id" uuid,
	CONSTRAINT "blog_revision_products_revision_id_position_pk" PRIMARY KEY("revision_id","position"),
	CONSTRAINT "blog_revision_products_position_check" CHECK ("blog_revision_products"."position" >= 0),
	CONSTRAINT "blog_revision_products_placement_check" CHECK ("blog_revision_products"."placement" IN ('RELATED', 'COMPARISON'))
);
--> statement-breakpoint
ALTER TABLE "blog_revision_products" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "blog_article_revisions" ADD CONSTRAINT "blog_article_revisions_cover_media_id_media_assets_id_fk" FOREIGN KEY ("cover_media_id") REFERENCES "public"."media_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_article_revisions" ADD CONSTRAINT "blog_revisions_article_fk" FOREIGN KEY ("article_id") REFERENCES "public"."blog_articles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_articles" ADD CONSTRAINT "blog_articles_draft_revision_fk" FOREIGN KEY ("id","draft_revision_id") REFERENCES "public"."blog_article_revisions"("article_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_articles" ADD CONSTRAINT "blog_articles_published_revision_fk" FOREIGN KEY ("id","published_revision_id") REFERENCES "public"."blog_article_revisions"("article_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_revision_media" ADD CONSTRAINT "blog_revision_media_revision_id_blog_article_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."blog_article_revisions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_revision_media" ADD CONSTRAINT "blog_revision_media_media_asset_id_media_assets_id_fk" FOREIGN KEY ("media_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_revision_products" ADD CONSTRAINT "blog_revision_products_revision_id_blog_article_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."blog_article_revisions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_revision_products" ADD CONSTRAINT "blog_revision_products_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_revision_products" ADD CONSTRAINT "blog_revision_products_variant_id_product_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "blog_revisions_cover_idx" ON "blog_article_revisions" USING btree ("cover_media_id");--> statement-breakpoint
CREATE INDEX "blog_articles_published_idx" ON "blog_articles" USING btree ("first_published_at","id") WHERE "blog_articles"."status" = 'PUBLISHED';--> statement-breakpoint
CREATE INDEX "blog_revision_media_asset_idx" ON "blog_revision_media" USING btree ("media_asset_id");--> statement-breakpoint
CREATE INDEX "blog_revision_products_product_idx" ON "blog_revision_products" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "blog_revision_products_variant_idx" ON "blog_revision_products" USING btree ("variant_id");
--> statement-breakpoint
REVOKE ALL ON TABLE public.blog_articles, public.blog_article_revisions,
  public.blog_revision_media, public.blog_revision_products FROM PUBLIC, anon, authenticated, service_role;
--> statement-breakpoint
INSERT INTO public.permissions (id, name) VALUES
  ('018f0000-0000-7000-8000-00000000002c', 'blog:edit'),
  ('018f0000-0000-7000-8000-00000000002d', 'blog:publish')
ON CONFLICT (name) DO NOTHING;
--> statement-breakpoint
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r CROSS JOIN public.permissions p
WHERE (r.name = 'SUPER_ADMIN' AND p.name IN ('blog:edit', 'blog:publish'))
   OR (r.name = 'ADMIN_CATALOG' AND p.name = 'blog:edit')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- Use the same conflicting asset lock as the existing Multimedia deletion workflow.
CREATE FUNCTION public.guard_blog_image_reference() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $function$
DECLARE asset_id uuid := (to_jsonb(NEW)->>TG_ARGV[0])::uuid;
BEGIN
  IF asset_id IS NULL THEN RETURN NEW; END IF;
  PERFORM 1 FROM public.media_assets m
  WHERE m.id = asset_id AND m.security_class = 'PUBLIC_MEDIA' AND m.media_type = 'IMAGE'
    AND m.mime_type IN ('image/webp', 'image/png', 'image/jpeg')
    AND m.deletion_requested_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.media_deletion_requests d WHERE d.asset_id = m.id)
    AND NOT EXISTS (SELECT 1 FROM public.payment_instruction_versions p WHERE p.qr_media_id = m.id)
    AND NOT EXISTS (SELECT 1 FROM public.payment_submissions p WHERE p.proof_media_id = m.id)
  FOR SHARE OF m;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'La imagen no está disponible para el blog.'
      USING ERRCODE = '23514', CONSTRAINT = 'blog_image_reference_available';
  END IF;
  RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER blog_revision_cover_guard BEFORE INSERT OR UPDATE OF cover_media_id
ON public.blog_article_revisions FOR EACH ROW
EXECUTE FUNCTION public.guard_blog_image_reference('cover_media_id');
--> statement-breakpoint
CREATE TRIGGER blog_revision_media_guard BEFORE INSERT OR UPDATE OF media_asset_id
ON public.blog_revision_media FOR EACH ROW
EXECUTE FUNCTION public.guard_blog_image_reference('media_asset_id');
--> statement-breakpoint
-- Derive references from the persisted body so a writer cannot forget to register images.
CREATE FUNCTION public.record_blog_body_media() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $function$
BEGIN
  INSERT INTO public.blog_revision_media (revision_id, media_asset_id)
  SELECT DISTINCT NEW.id, (block.value #>> '{image,assetId}')::uuid
  FROM jsonb_array_elements(NEW.blocks) AS block(value) WHERE block.value->>'type' = 'image';
  RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER blog_revision_body_media AFTER INSERT ON public.blog_article_revisions
FOR EACH ROW EXECUTE FUNCTION public.record_blog_body_media();
--> statement-breakpoint
CREATE FUNCTION public.guard_blog_revision_update() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $function$
BEGIN
  IF (to_jsonb(NEW) - 'published_at') IS DISTINCT FROM (to_jsonb(OLD) - 'published_at')
     OR (OLD.published_at IS NOT NULL AND NEW.published_at IS DISTINCT FROM OLD.published_at) THEN
    RAISE EXCEPTION 'El contenido de una revisión editorial es inmutable.'
      USING ERRCODE = '23514', CONSTRAINT = 'blog_revision_immutable';
  END IF;
  RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER blog_revision_immutable BEFORE UPDATE ON public.blog_article_revisions
FOR EACH ROW EXECUTE FUNCTION public.guard_blog_revision_update();
--> statement-breakpoint
-- A rollback Worker does not query blog references, but it must set deletion_requested_at
-- before touching R2. Reject that step in the database regardless of its application version.
CREATE FUNCTION public.guard_blog_image_removal() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $function$
BEGIN
  IF NEW.deletion_requested_at IS NULL AND NEW.security_class = 'PUBLIC_MEDIA'
     AND NEW.media_type = 'IMAGE' AND NEW.mime_type IN ('image/webp', 'image/png', 'image/jpeg') THEN
    RETURN NEW;
  END IF;
  IF row_security_active('public.blog_revision_media'::regclass)
     OR row_security_active('public.blog_article_revisions'::regclass) THEN
    RAISE EXCEPTION 'No se pueden comprobar las referencias del blog.' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.blog_article_revisions r WHERE r.cover_media_id = OLD.id)
     OR EXISTS (SELECT 1 FROM public.blog_revision_media m WHERE m.media_asset_id = OLD.id) THEN
    RAISE EXCEPTION 'La imagen se utiliza en el blog.'
      USING ERRCODE = '23514', CONSTRAINT = 'blog_image_reference_in_use';
  END IF;
  RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER blog_media_removal_guard
BEFORE UPDATE OF deletion_requested_at, security_class, media_type, mime_type ON public.media_assets
FOR EACH ROW EXECUTE FUNCTION public.guard_blog_image_removal();
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.guard_blog_image_reference(), public.guard_blog_image_removal(),
  public.record_blog_body_media(), public.guard_blog_revision_update()
FROM PUBLIC, anon, authenticated, service_role;
