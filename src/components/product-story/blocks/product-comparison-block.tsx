import Image from "next/image";
import type { CSSProperties } from "react";
import type { ProductComparisonPayload } from "@/lib/catalog/product-comparison-schema";
import { projectProductComparison, type ComparisonProduct } from "@/lib/catalog/product-comparison";
import { formatCurrency } from "@/lib/utils/currency";
import { ProductComparisonScroll } from "./product-comparison-scroll";
import styles from "./product-comparison-block.module.css";

interface Props {
  payload: ProductComparisonPayload;
  currentId: string;
  products: ReadonlyMap<string, ComparisonProduct>;
}

export function ProductComparisonBlock({ payload, currentId, products }: Props) {
  const comparison = projectProductComparison(currentId, payload, products);
  if (!comparison) return null;
  return <ProductComparisonTable title={payload.title} comparison={comparison} />;
}

export function ProductComparisonTable({
  title: customTitle,
  comparison,
}: {
  title?: string;
  comparison: NonNullable<ReturnType<typeof projectProductComparison>>;
}) {
  const { models, rows } = comparison;
  const title = customTitle?.trim() ? customTitle.trim() : "Comparación de productos";
  return (
    <section className={styles.section} aria-label={title}>
      <h2>{title}</h2>
      <ProductComparisonScroll label={`Tabla de ${title}`}>
        <table
          className={styles.table}
          style={{ "--comparison-models": models.length } as CSSProperties}
        >
          <colgroup>
            <col className={styles.featureColumn} />
            <col span={models.length} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Característica</th>
              {models.map(({ product, variant, current }) => {
                const imageUrl = variant.imageUrl ?? product.imageUrl;
                return (
                  <th scope="col" key={product.id} data-current={current}>
                    <div className={styles.productHeader}>
                      <div className={styles.imageSlot}>
                        {imageUrl && (
                          <Image
                            src={imageUrl}
                            alt=""
                            fill
                            sizes="(max-width: 640px) 72px, 112px"
                            unoptimized
                            loading="lazy"
                          />
                        )}
                      </div>
                      <span className={styles.productName}>{product.name}</span>
                      {product.variants.length > 1 && <small>{variant.title}</small>}
                      <span className={styles.price}>{formatCurrency(variant.priceCents)}</span>
                      <small>{variant.inStock ? "En stock" : "Agotado"}</small>
                      {current && <span className={styles.current}>Producto actual</span>}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ key, label, values }) => (
              <tr key={key}>
                <th scope="row">{label}</th>
                {values.map((value, column) => (
                  <td key={models[column]?.product.id}>{value ?? "—"}</td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            {models.some(({ note }) => note) && (
              <tr>
                <th scope="row">Recomendación</th>
                {models.map(({ product, note }) => (
                  <td key={product.id}>{note?.trim() ? note : "—"}</td>
                ))}
              </tr>
            )}
            <tr>
              <th scope="row">
                <span className={styles.srOnly}>Ver ficha</span>
              </th>
              {models.map(({ product, current, href }) => (
                <td key={product.id}>
                  {!current && (
                    <a href={href} aria-label={`Ver producto: ${product.name}`}>
                      Ver producto
                    </a>
                  )}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </ProductComparisonScroll>
    </section>
  );
}
