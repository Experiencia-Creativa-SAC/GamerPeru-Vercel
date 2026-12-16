import { randomUUID } from "node:crypto";
import type { Sql } from "postgres";

export async function seedBulkProductFixtures(sql: Sql, count = 24) {
  const brandId = randomUUID();
  const categoryId = randomUUID();
  const locationId = randomUUID();
  const mediaId = randomUUID();
  const orderId = randomUUID();
  const prefix = `bulk-${brandId.slice(0, 8)}`;
  const products = Array.from({ length: count }, (_, index) => ({
    id: randomUUID(),
    brand_id: brandId,
    category_id: categoryId,
    name: `${prefix} producto ${index}`,
    slug: `${prefix}-producto-${index}`,
    primary_media_id: mediaId,
    status:
      index === 2 ? "ARCHIVED" : index === 0 || index === 3 || index === 5 ? "PUBLISHED" : "DRAFT",
  }));
  const variants = products.map(({ id }, index) => ({
    id: randomUUID(),
    product_id: id,
    sku: `${prefix}-${index}`,
    title: "Principal",
    price_cents: 2000,
    status: index === 1 ? "INACTIVE" : "ACTIVE",
  }));
  const second = { ...variants[0]!, id: randomUUID(), sku: `${prefix}-extra`, title: "Segunda" };
  const allVariants = [...variants, second];
  const inventory = allVariants.flatMap(({ id }, index) =>
    index < 3 || index === 4 || index >= 8
      ? [
          {
            id: randomUUID(),
            variant_id: id,
            location_id: locationId,
            quantity_on_hand: index === 4 ? 0 : 3,
            quantity_reserved: index === 0 ? 1 : 0,
            quantity_allocated: index === 0 ? 1 : 0,
          },
        ]
      : []
  );
  const ledger = inventory.find(({ variant_id }) => variant_id === variants[4]!.id)!;
  const ids = products.map(({ id }) => id);
  await sql.begin(async (tx) => {
    await tx`INSERT INTO brands(id,name,slug,status) VALUES(${brandId},${prefix},${prefix},'PUBLISHED')`;
    await tx`INSERT INTO categories(id,name,slug,status) VALUES(${categoryId},${prefix},${prefix},'PUBLISHED')`;
    await tx`INSERT INTO inventory_locations(id,name,code) VALUES(${locationId},${prefix},${prefix})`;
    await tx`INSERT INTO media_assets(id,object_key,mime_type,file_size_bytes) VALUES(${mediaId},${`${prefix}/shared.webp`},'image/webp',1024)`;
    await tx`INSERT INTO products ${tx(products)}`;
    await tx`INSERT INTO product_variants ${tx(allVariants)}`;
    await tx`INSERT INTO inventory_items ${tx(inventory)}`;
    await tx`INSERT INTO inventory_ledger_entries
      (id,inventory_item_id,movement_type,quantity_on_hand_after,quantity_reserved_after,
       quantity_allocated_after,reference_type,reference_id,actor_id)
      VALUES(${randomUUID()},${ledger.id},'MANUAL_ADJUSTMENT',0,0,0,'MANUAL_AUDIT',${prefix},${prefix})`;
    await tx`INSERT INTO orders(id,order_number,customer_email,customer_phone,subtotal_cents,total_cents)
      VALUES(${orderId},${`GP-${prefix}`},'bulk-fixture@example.invalid','999000000',2000,2000)`;
    await tx`INSERT INTO order_items(id,order_id,variant_id,sku_snapshot,product_name_snapshot,
      variant_title_snapshot,unit_price_cents_snapshot,quantity,line_total_cents)
      VALUES(${randomUUID()},${orderId},${variants[3]!.id},${variants[3]!.sku},${products[3]!.name},'Principal',2000,1,2000)`;
    await tx`UPDATE products SET pdp_config=${tx.json({ accessories: { enabled: true, variantIds: [variants[6]!.id] } })}
      WHERE id=${products[7]!.id}`;
  });
  return {
    brandId,
    categoryId,
    prefix,
    products,
    variants,
    mediaId,
    ledgerId: ledger.id,
    orderId,
    async cleanup() {
      await sql.begin(async (tx) => {
        await tx`DELETE FROM audit_events WHERE target_type='product' AND target_id IN ${tx(ids)}`;
        await tx`DELETE FROM order_items WHERE order_id=${orderId}`;
        await tx`DELETE FROM orders WHERE id=${orderId}`;
        await tx`DELETE FROM inventory_ledger_entries WHERE inventory_item_id=${ledger.id}`;
        await tx`DELETE FROM inventory_items WHERE location_id=${locationId}`;
        await tx`DELETE FROM products WHERE id IN ${tx(ids)}`;
        await tx`DELETE FROM media_assets WHERE id=${mediaId}`;
        await tx`DELETE FROM inventory_locations WHERE id=${locationId}`;
        await tx`DELETE FROM categories WHERE id=${categoryId}`;
        await tx`DELETE FROM brands WHERE id=${brandId}`;
      });
    },
  };
}
