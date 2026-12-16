import { randomUUID } from "node:crypto";
import type { Sql } from "postgres";

export const mediaFixtureNames = [
  "mouse-negro",
  "mouse-blanco",
  "vista-superior",
  "vista-lateral",
  "vista-inferior",
  "detalle-sensor",
  "ergonomia",
  "plano-dimensiones",
  "switch-optico",
  "accesorio-receptor",
  "accesorio-cable",
  "contenido-caja",
  "portada-coleccion",
];
export async function seedMediaLibraryFixtures(sql: Sql) {
  const prefix = "qa-" + randomUUID().slice(0, 6);
  const brandId = randomUUID();
  const categoryId = randomUUID();
  const catalog = [0, 1].map((index) => ({
    id: randomUUID(),
    name: "Mouse de prueba " + (index + 1),
    slug: prefix + "-mouse-" + index,
    brand_id: brandId,
    category_id: categoryId,
    status: "PUBLISHED",
  }));
  const variants = catalog.map(({ id }, index) => ({
    id: randomUUID(),
    product_id: id,
    sku: prefix + "-" + index,
    title: "Negro",
    price_cents: 15000,
    status: "ACTIVE",
  }));
  const assets = Array.from({ length: 26 }, (_, index) => {
    const mime_type = index % 2 === 0 ? "image/png" : "image/webp";
    const suffix = index < mediaFixtureNames.length ? "" : "-alternativa";
    const name = prefix + "-" + mediaFixtureNames[index % mediaFixtureNames.length] + suffix;
    return {
      id: randomUUID(),
      object_key: "library/images/" + name + (index % 2 === 0 ? ".png" : ".webp"),
      mime_type,
      height: 900,
      width: 1200,
      file_size_bytes: 95000 + index * 6789,
      security_class: "PUBLIC_MEDIA",
      created_at: new Date(`2026-07-${String(1 + index).padStart(2, "0")}T18:00:00Z`),
    };
  });
  const proof = {
    ...assets[0]!,
    id: randomUUID(),
    object_key: prefix + "-private-proof.png",
    security_class: "PRIVATE_PAYMENT_PROOF",
  };
  await sql.begin(async (tx) => {
    await tx`insert into brands(id, name, slug, status) values (${brandId}, ${prefix}, ${prefix}, 'PUBLISHED')`;
    await tx`insert into categories(id, name, slug, status) values (${categoryId}, ${prefix}, ${prefix}, 'PUBLISHED')`;
    await tx`insert into products ${tx(catalog)}`;
    await tx`insert into product_variants ${tx(variants)}`;
    await tx`insert into media_assets ${tx(assets.concat(proof))}`;
    await tx`update products set primary_media_id = ${assets[25]!.id} where id = ${catalog[0]!.id}`;
  });
  return {
    prefix,
    catalog,
    variants,
    assets,
    proof,
    async cleanup() {
      await sql.begin(async (tx) => {
        await tx`delete from audit_events where target_id in ${tx(catalog.map((p) => p.id))} or metadata->>'product_id' in ${tx(catalog.map((p) => p.id))}`;
        await tx`delete from products where id in ${tx(catalog.map((p) => p.id))}`;
        await tx`delete from media_assets where id in ${tx([...assets, proof].map((asset) => asset.id))}`;
        await tx`delete from categories where id = ${categoryId}`;
        await tx`delete from brands where id = ${brandId}`;
      });
    },
  };
}
