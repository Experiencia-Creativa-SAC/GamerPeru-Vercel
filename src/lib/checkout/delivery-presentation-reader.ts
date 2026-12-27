import "server-only";

import { inArray } from "drizzle-orm";
import { revalidateTag, unstable_cache } from "next/cache";
import { db } from "@/db";
import { shippingMethods } from "@/db/schema";
import { CATALOG_REVALIDATE_SECONDS, isCatalogCacheEnabled } from "@/lib/catalog/catalog-cache";
import {
  DEFAULT_DELIVERY_PRESENTATION,
  DELIVERY_PRESENTATION_CODE,
  PUBLIC_CHECKOUT_DELIVERY_CODES,
  deliveryPresentationOptions,
  deliveryPresentationSchema,
} from "./delivery-presentation";

const TAG = "storefront-delivery-options";

export async function readDeliveryPresentation() {
  const rows = await db
    .select({
      code: shippingMethods.code,
      active: shippingMethods.isActive,
      config: shippingMethods.checkoutPolicy,
    })
    .from(shippingMethods)
    .where(
      inArray(shippingMethods.code, [
        DELIVERY_PRESENTATION_CODE,
        ...Object.values(PUBLIC_CHECKOUT_DELIVERY_CODES),
      ])
    );
  const settings = rows.find((row) => row.code === DELIVERY_PRESENTATION_CODE);
  return deliveryPresentationOptions(
    settings ? deliveryPresentationSchema.parse(settings.config) : DEFAULT_DELIVERY_PRESENTATION,
    new Set(rows.filter((row) => row.active).map((row) => row.code))
  );
}

async function readEnabledDeliveryPresentation() {
  return (await readDeliveryPresentation()).filter((option) => option.active);
}

export const getPublicDeliveryOptions = isCatalogCacheEnabled()
  ? unstable_cache(readEnabledDeliveryPresentation, [TAG], {
      tags: [TAG],
      revalidate: CATALOG_REVALIDATE_SECONDS,
    })
  : readEnabledDeliveryPresentation;

export function revalidateDeliveryPresentation() {
  revalidateTag(TAG, "max");
}
