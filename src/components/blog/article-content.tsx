import Image from "next/image";
import { ArrowUpRight, ImageOff } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import Link from "@/components/app-link";
import { variantUrlSlug, VARIANT_URL_PARAM } from "@/lib/catalog/product-variant-selection";
import type { ComparisonProduct } from "@/lib/catalog/product-comparison";
import type { BlogBlock, BlogDocument, BlogProductReference } from "@/lib/blog/contract";
import { blogCategoryLabels } from "@/lib/blog/categories";
import { blogListPath } from "@/lib/blog/paths";
import styles from "./blog.module.css";

const currency = new Intl.NumberFormat("es-PE", { style: "currency", currency: "PEN" });
const date = new Intl.DateTimeFormat("es-PE", { dateStyle: "long", timeZone: "America/Lima" });

export function BlogDate({ value }: { value: string }) {
  return <time dateTime={value}>{date.format(new Date(value))}</time>;
}

type Runs = Extract<BlogBlock, { type: "paragraph" }>["runs"];
type Article = Pick<
  BlogDocument,
  | "title"
  | "summary"
  | "category"
  | "authorName"
  | "authorUrl"
  | "cover"
  | "blocks"
  | "relatedProducts"
>;

function Inline({ runs }: { runs: Runs }) {
  return runs.map(({ text, strong, emphasis, href }, i) => {
    let content: ReactNode = text;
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

export function BlogImage({
  src,
  alt,
  priority = false,
  sizes,
}: {
  src: string | null;
  alt: string;
  priority?: boolean;
  sizes: string;
}) {
  return src ? (
    <Image
      src={src}
      alt={alt}
      fill
      unoptimized
      sizes={sizes}
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : undefined}
    />
  ) : (
    <ImageOff size={26} aria-hidden="true" />
  );
}

function Photo({
  image,
  url,
  cover = false,
}: {
  image: NonNullable<Article["cover"]>;
  url?: string | null;
  cover?: boolean;
}) {
  if (!url) return null;
  return (
    <figure className={cover ? styles.cover : styles.photo}>
      <div className={styles.photoFrame}>
        <BlogImage
          src={url}
          alt={image.alt}
          priority={cover}
          sizes={cover ? "(max-width: 900px) 100vw, 1120px" : "(max-width: 740px) 100vw, 720px"}
        />
      </div>
      {image.caption && <figcaption>{image.caption}</figcaption>}
    </figure>
  );
}

function selectModel(
  entry: BlogProductReference,
  products: ReadonlyMap<string, ComparisonProduct>
) {
  const product = products.get(entry.productId);
  if (!product) return null;
  const variant = entry.variantId
    ? product.variants.find(({ id }) => id === entry.variantId)
    : (product.variants.find(({ inStock }) => inStock) ?? product.variants[0]);
  if (!variant) return null;
  const selection = variantUrlSlug(variant);
  const unique =
    selection && product.variants.filter((v) => variantUrlSlug(v) === selection).length === 1;
  const href =
    "/productos/" +
    product.slug +
    (unique ? "?" + new URLSearchParams({ [VARIANT_URL_PARAM]: selection }) : "");
  return { product, variant, href };
}

function TableViewport({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.tableViewport} tabIndex={0} role="region" aria-label={label}>
      {children}
    </div>
  );
}

function Comparison({
  block,
  products,
  id,
  preview,
}: {
  block: Extract<BlogBlock, { type: "comparison" }>;
  products: ReadonlyMap<string, ComparisonProduct>;
  id: string;
  preview: boolean;
}) {
  const models = block.models.flatMap((entry) => {
    const model = selectModel(entry, products);
    return model ? [{ ...model, note: entry.note }] : [];
  });
  if (models.length < 2)
    return preview ? <p>La comparativa requiere dos modelos visibles en el catálogo.</p> : null;
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>{block.title}</h2>
      <TableViewport label={block.title}>
        <table className={styles.comparison}>
          <thead>
            <tr>
              <th scope="col">Característica</th>
              {models.map(({ product, variant, href }) => (
                <th scope="col" key={product.id + ":" + variant.id}>
                  <Link href={href} prefetch={false}>
                    {product.name}
                  </Link>
                  <small>{variant.title}</small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.fields.map((key) => {
              const origin = models.find(({ product }) =>
                product.fields.some((field) => field.key === key)
              );
              const reference = origin?.product.fields.find((field) => field.key === key);
              if (!reference) return null;
              return (
                <tr key={key}>
                  <th scope="row">{reference.label}</th>
                  {models.map(({ product, variant }) => {
                    const field = product.fields.find((option) => option.key === key);
                    const comparable =
                      field?.dataType === reference.dataType &&
                      (field.unit ?? "") === (reference.unit ?? "") &&
                      (product.categoryId === origin?.product.categoryId ||
                        field.label.toLowerCase() === reference.label.toLowerCase());
                    return (
                      <td key={product.id + ":" + variant.id}>
                        {comparable ? (variant.values[key] ?? "—") : "—"}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            {models.some(({ note }) => note) && (
              <tr>
                <th scope="row">Nota editorial</th>
                {models.map(({ product, variant, note }) => (
                  <td key={product.id + ":" + variant.id}>{note || "—"}</td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      </TableViewport>
    </section>
  );
}

function Block({
  block,
  id,
  products,
  images,
  preview,
}: {
  block: BlogBlock;
  id: string;
  products: ReadonlyMap<string, ComparisonProduct>;
  images: ReadonlyMap<string, string | null>;
  preview: boolean;
}) {
  switch (block.type) {
    case "heading":
      return block.level === 2 ? <h2 id={id}>{block.text}</h2> : <h3 id={id}>{block.text}</h3>;
    case "paragraph":
      return (
        <p>
          <Inline runs={block.runs} />
        </p>
      );
    case "image":
      return <Photo image={block.image} url={images.get(block.image.assetId)} />;
    case "list": {
      const List = block.ordered ? "ol" : "ul";
      return (
        <List>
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
        <TableViewport label="Tabla del artículo">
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
        </TableViewport>
      );
    case "comparison":
      return <Comparison block={block} products={products} id={id} preview={preview} />;
  }
}

export function ArticleContent({
  article,
  media,
  catalog,
  publishedAt,
  updatedAt,
  preview = false,
}: {
  article: Article;
  media: { id: string; url: string | null }[];
  catalog: ComparisonProduct[];
  publishedAt?: string;
  updatedAt?: string;
  preview?: boolean;
}) {
  const products = new Map(catalog.map((item) => [item.id, item]));
  const images = new Map(media.map((item) => [item.id, item.url]));
  const headings = article.blocks.flatMap((block, index) =>
    block.type === "heading"
      ? [{ id: "seccion-" + (index + 1), text: block.text, level: block.level }]
      : []
  );
  const related = article.relatedProducts
    .map((entry) => selectModel(entry, products))
    .filter((item) => item !== null);
  return (
    <article className={styles.article}>
      <header className={styles.articleHeader}>
        {preview ? (
          <p className={styles.eyebrow}>{blogCategoryLabels[article.category]}</p>
        ) : (
          <Link href={blogListPath(article.category)} prefetch={false} className={styles.eyebrow}>
            {blogCategoryLabels[article.category]}
          </Link>
        )}
        <h1>{article.title}</h1>
        {article.summary && <p className={styles.standfirst}>{article.summary}</p>}
        <div className={styles.byline}>
          {article.authorName &&
            (article.authorUrl ? (
              <a href={article.authorUrl} rel="noreferrer">
                {article.authorName}
              </a>
            ) : (
              <span>{article.authorName}</span>
            ))}
          {publishedAt && <BlogDate value={publishedAt} />}
          {updatedAt && updatedAt !== publishedAt && (
            <span>
              Actualizado el <BlogDate value={updatedAt} />
            </span>
          )}
        </div>
      </header>
      {article.cover && (
        <Photo image={article.cover} url={images.get(article.cover.assetId)} cover />
      )}
      <div className={styles.readingGrid}>
        {headings.length >= 2 && (
          <aside className={styles.toc}>
            <nav aria-label="Índice de contenidos">
              <p>En este artículo</p>
              <ul>
                {headings.map(({ id, text, level }) => (
                  <li key={id} data-level={level}>
                    <a href={"#" + id}>{text}</a>
                  </li>
                ))}
              </ul>
            </nav>
          </aside>
        )}
        <div className={styles.prose}>
          {article.blocks.map((block, index) => (
            <Block
              key={index}
              block={block}
              id={"seccion-" + (index + 1)}
              products={products}
              images={images}
              preview={preview}
            />
          ))}
        </div>
      </div>
      {related.length > 0 && (
        <section className={styles.section} aria-labelledby="blog-related-products">
          <h2 id="blog-related-products">Productos relacionados</h2>
          <ul className={styles.productGrid}>
            {related.map(({ product, variant, href }) => (
              <li key={product.id}>
                <Link className={styles.product} href={href} prefetch={false}>
                  <div className={styles.productImage}>
                    <BlogImage src={variant.imageUrl ?? product.imageUrl} alt="" sizes="96px" />
                  </div>
                  <div>
                    <h3>
                      {product.name} <ArrowUpRight aria-hidden="true" size={14} />
                    </h3>
                    <p>{variant.title}</p>
                    <span className={styles.productPrice}>
                      {currency.format(variant.priceCents / 100)}
                    </span>
                    <span className={styles.availability} data-in-stock={variant.inStock}>
                      {variant.inStock ? "Disponible" : "Agotado"}
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
