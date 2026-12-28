import type { Metadata } from "next";
import Image from "next/image";
import { ArrowLeft, LockKeyhole } from "lucide-react";
import { notFound } from "next/navigation";
import { Fragment } from "react";
import { z } from "zod";
import Link from "@/components/app-link";
import { getVerifiedAuthContext } from "@/lib/auth/rbac";
import { readBlogEditor } from "@/lib/blog/admin-reader";
import { blogCategoryLabels } from "@/lib/blog/categories";
import type { BlogBlock } from "@/lib/blog/contract";
import styles from "../../blog.module.css";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const metadata: Metadata = {
  title: "Vista previa privada | Blog",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

const currency = new Intl.NumberFormat("es-PE", { style: "currency", currency: "PEN" });
type Runs = Extract<BlogBlock, { type: "paragraph" }>["runs"];

function Inline({ runs }: { runs: Runs }) {
  return runs.map(({ text, strong, emphasis, href }, i) => {
    let content: React.ReactNode = text;
    if (strong) content = <strong>{content}</strong>;
    if (emphasis) content = <em>{content}</em>;
    return (
      <Fragment key={i}>
        {href ? (
          <a href={href} rel="noreferrer">
            {content}
          </a>
        ) : (
          content
        )}
      </Fragment>
    );
  });
}
function Photo({ image, url }: { image: { alt: string; caption?: string }; url?: string | null }) {
  if (!url) return null;
  return (
    <figure className={styles.previewPhoto}>
      <Image src={url} alt={image.alt} width={980} height={510} unoptimized />
      {image.caption && <figcaption>{image.caption}</figcaption>}
    </figure>
  );
}

export default async function BlogPreview({ params }: { params: Promise<{ articleId: string }> }) {
  const id = z
    .string()
    .uuid()
    .safeParse((await params).articleId);
  if (!id.success) notFound();
  const auth = await getVerifiedAuthContext();
  if (auth.status !== "READY" || !auth.permissions.has("blog:edit")) notFound();
  const editor = await readBlogEditor(id.data);
  if (!editor) notFound();
  const { document, products, media } = editor;
  const images = new Map(media.map((image) => [image.id, image.url]));
  const byId = new Map(
    products.filter((item) => item.visibleInCatalog).map((item) => [item.id, item])
  );
  const choose = (entry: { productId: string; variantId: string | null }) => {
    const product = byId.get(entry.productId);
    const variant = entry.variantId
      ? product?.variants.find((item) => item.id === entry.variantId)
      : (product?.variants.find(({ inStock }) => inStock) ?? product?.variants[0]);
    return product && variant ? { product, variant } : null;
  };
  const related = document.relatedProducts.map(choose).filter((item) => item !== null);
  return (
    <div className={styles.workspace}>
      <div className={styles.previewHeader}>
        <Link href={"/admin/blog/" + editor.articleId} className={styles.back}>
          <ArrowLeft size={17} /> Volver al editor
        </Link>
        <span className={styles.badge}>
          <LockKeyhole size={14} /> Vista previa privada
        </span>
      </div>
      <article className={styles.previewArticle}>
        <header>
          <p className={styles.previewCategory}>{blogCategoryLabels[document.category]}</p>
          <h1>{document.title}</h1>
          {document.summary && <p className={styles.standfirst}>{document.summary}</p>}
          {document.authorName && <p className={styles.muted}>{document.authorName}</p>}
        </header>
        {document.cover && (
          <Photo image={document.cover} url={images.get(document.cover.assetId)} />
        )}
        {document.blocks.map((block, index) => {
          switch (block.type) {
            case "heading":
              return block.level === 2 ? (
                <h2 key={index}>{block.text}</h2>
              ) : (
                <h3 key={index}>{block.text}</h3>
              );
            case "paragraph":
              return (
                <p key={index}>
                  <Inline runs={block.runs} />
                </p>
              );
            case "image":
              return (
                <Photo key={index} image={block.image} url={images.get(block.image.assetId)} />
              );
            case "list": {
              const List = block.ordered ? "ol" : "ul";
              return (
                <List key={index}>
                  {block.items.map((runs, i) => (
                    <li key={i}>
                      <Inline runs={runs} />
                    </li>
                  ))}
                </List>
              );
            }
            case "table":
              return (
                <div
                  className={styles.tableViewport}
                  tabIndex={0}
                  role="region"
                  aria-label="Tabla"
                  key={index}
                >
                  <table>
                    <thead>
                      <tr>
                        {block.table.headings.map((value, i) => (
                          <th key={i} scope="col">
                            {value}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {block.table.rows.map((row, n) => (
                        <tr key={n}>
                          {row.map((value, i) => (
                            <td key={i}>{value}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            case "comparison": {
              const models = block.models.map(choose).filter((item) => item !== null);
              if (models.length < 2)
                return (
                  <p key={index} className={styles.muted}>
                    La comparativa requiere dos modelos visibles en el catálogo.
                  </p>
                );
              return (
                <section key={index}>
                  <h2>{block.title}</h2>
                  <div
                    className={styles.tableViewport}
                    tabIndex={0}
                    role="region"
                    aria-label={block.title}
                  >
                    <table>
                      <thead>
                        <tr>
                          <th scope="col">Característica</th>
                          {models.map(({ product, variant }, index) => (
                            <th scope="col" key={product.id + ":" + index}>
                              {product.name}
                              <br />
                              {variant.title}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {block.fields.map((key) => {
                          const origin = models.find(({ product }) =>
                            product.fields.some((field) => field.key === key)
                          );
                          const reference = origin?.product.fields.find(
                            (field) => field.key === key
                          );
                          if (!reference) return null;
                          return (
                            <tr key={key}>
                              <th scope="row">{reference.label}</th>
                              {models.map(({ product, variant }, i) => {
                                const field = product.fields.find((option) => option.key === key);
                                const comparable =
                                  field?.dataType === reference.dataType &&
                                  (field.unit ?? "") === (reference.unit ?? "") &&
                                  (product.categoryId === origin?.product.categoryId ||
                                    field.label.toLowerCase() === reference.label.toLowerCase());
                                return (
                                  <td key={i}>{comparable ? (variant.values[key] ?? "—") : "—"}</td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              );
            }
          }
        })}
        {related.length > 0 && (
          <section aria-label="Productos relacionados">
            <h2>Productos relacionados</h2>
            <ul>
              {related.map(({ product, variant }) => (
                <li key={product.id}>
                  {product.name} · {variant.title}
                  {variant.inStock
                    ? " · " + currency.format(variant.priceCents / 100)
                    : " · Agotado"}
                </li>
              ))}
            </ul>
          </section>
        )}
      </article>
    </div>
  );
}
