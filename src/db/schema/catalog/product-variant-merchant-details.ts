import { sql } from "drizzle-orm";
import { check, pgTable, uuid, varchar } from "drizzle-orm/pg-core";
import { productVariants } from "./product-variants";

/** Merchant metadata curated against manufacturer records, outside storefront variant attributes. */
export const productVariantMerchantDetails = pgTable(
  "product_variant_merchant_details",
  {
    variantId: uuid("variant_id")
      .primaryKey()
      .references(() => productVariants.id, { onDelete: "cascade" }),
    condition: varchar("condition", { length: 11 })
      .$type<"new" | "refurbished" | "used">()
      .notNull()
      .default("new"),
    verifiedGtin: varchar("verified_gtin", { length: 14 }),
    verifiedMpn: varchar("verified_mpn", { length: 70 }),
  },
  (table) => [
    check(
      "product_variant_merchant_condition_check",
      sql`${table.condition} in ('new', 'refurbished', 'used')`
    ),
    check(
      "product_variant_merchant_gtin_check",
      sql`${table.verifiedGtin} ~ '^([0-9]{8}|[0-9]{12,14})$'`
    ),
    check("product_variant_merchant_mpn_check", sql`length(trim(${table.verifiedMpn})) > 0`),
  ]
).enableRLS();
