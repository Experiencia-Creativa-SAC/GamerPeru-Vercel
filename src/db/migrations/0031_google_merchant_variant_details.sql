CREATE TABLE "product_variant_merchant_details" (
	"variant_id" uuid PRIMARY KEY NOT NULL,
	"condition" varchar(11) DEFAULT 'new' NOT NULL,
	"verified_gtin" varchar(14),
	"verified_mpn" varchar(70),
	CONSTRAINT "product_variant_merchant_condition_check" CHECK ("product_variant_merchant_details"."condition" in ('new', 'refurbished', 'used')),
	CONSTRAINT "product_variant_merchant_gtin_check" CHECK ("product_variant_merchant_details"."verified_gtin" ~ '^([0-9]{8}|[0-9]{12,14})$'),
	CONSTRAINT "product_variant_merchant_mpn_check" CHECK (length(trim("product_variant_merchant_details"."verified_mpn")) > 0)
);
--> statement-breakpoint
ALTER TABLE "product_variant_merchant_details" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "product_variant_merchant_details" ADD CONSTRAINT "product_variant_merchant_details_variant_id_product_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
REVOKE ALL ON TABLE public.product_variant_merchant_details FROM PUBLIC, anon, authenticated, service_role;
