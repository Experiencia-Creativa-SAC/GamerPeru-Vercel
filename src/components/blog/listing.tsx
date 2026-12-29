import { ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, Search } from "lucide-react";
import Link from "@/components/app-link";
import { BLOG_CATEGORIES, blogCategoryLabels, type BlogCategory } from "@/lib/blog/categories";
import { blogArticlePath, blogListPath, BLOG_SEARCH_LENGTH } from "@/lib/blog/paths";
import type { BlogCard } from "@/lib/blog/public-reader";
import { BlogDate, BlogImage } from "./article-content";
import styles from "./blog.module.css";

export function Breadcrumbs({ items }: { items: { href: string; title: string }[] }) {
  return (
    <nav className={styles.breadcrumbs} aria-label="Ruta de navegación">
      <ol>
        {items.map(({ href, title }, i) => (
          <li key={href}>
            {i === items.length - 1 ? (
              <span aria-current="page">{title}</span>
            ) : (
              <Link prefetch={false} href={href}>
                {title}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function BlogSearchForm({ query }: { query?: string }) {
  return (
    <form
      className={styles.searchForm}
      action="/blog/buscar"
      method="get"
      role="search"
      aria-label="Blog"
    >
      <label className={styles.searchLabel} htmlFor="blog-search">
        Buscar artículos
      </label>
      <input
        type="search"
        id="blog-search"
        name="q"
        minLength={3}
        maxLength={BLOG_SEARCH_LENGTH}
        defaultValue={query}
        placeholder="Buscar artículos…"
        autoComplete="off"
        required
      />
      <button type="submit" aria-label="Buscar artículos">
        <Search size={20} aria-hidden="true" />
      </button>
    </form>
  );
}

export function BlogCategories({
  category,
  home = false,
}: {
  category?: BlogCategory;
  home?: boolean;
}) {
  return (
    <nav className={styles.categoryNav} aria-label="Categorías del blog">
      <ul>
        <li>
          <Link prefetch={false} href={blogListPath()} aria-current={home ? "page" : undefined}>
            Todo el blog
          </Link>
        </li>
        {BLOG_CATEGORIES.map((slug) => (
          <li key={slug}>
            <Link
              prefetch={false}
              href={blogListPath(slug)}
              aria-current={category === slug ? "page" : undefined}
            >
              {blogCategoryLabels[slug]}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function Feature({ article }: { article: BlogCard }) {
  return (
    <section aria-labelledby="blog-featured-title">
      <Link href={blogArticlePath(article.slug)} prefetch={false} className={styles.feature}>
        <div className={styles.featureCopy}>
          <span className={styles.eyebrow}>
            Destacado <span aria-hidden="true">/</span> {blogCategoryLabels[article.category]}
          </span>
          <h2 id="blog-featured-title">{article.title}</h2>
          {article.summary && <p>{article.summary}</p>}
          <div className={styles.featureEnd}>
            <span>
              Leer artículo <ArrowUpRight size={18} aria-hidden="true" />
            </span>
            <BlogDate value={article.publishedAt} />
          </div>
        </div>
        {article.imageUrl && (
          <div className={styles.featureImage}>
            <BlogImage
              src={article.imageUrl}
              alt={article.coverAlt ?? ""}
              priority
              sizes="(max-width: 740px) 100vw, 57vw"
            />
          </div>
        )}
      </Link>
    </section>
  );
}

export function ArticleGrid({ cards }: { cards: BlogCard[] }) {
  return (
    <ul className={styles.cardGrid}>
      {cards.map((article) => (
        <li key={article.slug}>
          <article className={styles.card}>
            <Link href={blogArticlePath(article.slug)} prefetch={false}>
              {article.imageUrl && (
                <div className={styles.cardImage}>
                  <BlogImage
                    src={article.imageUrl}
                    alt={article.coverAlt ?? ""}
                    sizes="(max-width: 560px) 100vw, (max-width: 840px) 50vw, 420px"
                  />
                </div>
              )}
              <div className={styles.cardBody}>
                <span className={styles.eyebrow}>{blogCategoryLabels[article.category]}</span>
                <h3>{article.title}</h3>
                {article.summary && <p>{article.summary}</p>}
                <div className={styles.cardEnd}>
                  <BlogDate value={article.publishedAt} />
                  <ArrowUpRight size={19} aria-hidden="true" />
                </div>
              </div>
            </Link>
          </article>
        </li>
      ))}
    </ul>
  );
}

export function BlogEmpty({
  title,
  description,
  search = false,
}: {
  title: string;
  description: string;
  search?: boolean;
}) {
  const Icon = search ? Search : BookOpen;
  return (
    <section className={styles.empty} aria-labelledby="blog-empty-title">
      <div className={styles.emptyIcon}>
        <Icon size={26} strokeWidth={1.5} aria-hidden="true" />
      </div>
      <h2 id="blog-empty-title">{title}</h2>
      <p>{description}</p>
      {search && (
        <Link prefetch={false} href={blogListPath()}>
          Ver el blog <ArrowUpRight aria-hidden="true" size={17} />
        </Link>
      )}
    </section>
  );
}

export function BlogPagination({
  page,
  next,
  link,
}: {
  page: number;
  next: boolean;
  link: (page: number) => string;
}) {
  if (page === 1 && !next) return null;
  return (
    <nav className={styles.pagination} aria-label="Paginación">
      {page > 1 && (
        <Link href={link(page - 1)} prefetch={false} rel="prev">
          <ArrowLeft size={16} aria-hidden="true" /> Anterior
        </Link>
      )}
      <span aria-current="page">Página {page}</span>
      {next && (
        <Link href={link(page + 1)} prefetch={false} rel="next">
          Siguiente <ArrowRight size={16} aria-hidden="true" />
        </Link>
      )}
    </nav>
  );
}
