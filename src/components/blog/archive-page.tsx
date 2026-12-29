import { notFound } from "next/navigation";
import { blogCategoryLabels, type BlogCategory } from "@/lib/blog/categories";
import { blogListPath } from "@/lib/blog/paths";
import { blogMetadata } from "@/lib/blog/seo";
import { readBlogCategory, readBlogHome } from "@/lib/blog/public-reader";
import {
  ArticleGrid,
  BlogCategories,
  BlogEmpty,
  BlogPagination,
  BlogSearchForm,
  Breadcrumbs,
  Feature,
} from "./listing";
import styles from "./blog.module.css";

const introduction =
  "Guías, reviews y comparativas de periféricos gaming para elegir mejor tu equipo.";

export async function blogArchiveMetadata(page: number, category?: BlogCategory) {
  const result = category ? await readBlogCategory(category, page) : await readBlogHome(page);
  const title = category ? blogCategoryLabels[category] + " | Blog" : "Blog de periféricos gaming";
  const hasContent = result.cards.length > 0 || Boolean(result.featured);
  return blogMetadata({
    title: title + (page > 1 ? " · Página " + page : ""),
    description: introduction,
    path: blogListPath(category, page),
    index: hasContent,
  });
}

export async function BlogArchivePage({
  page,
  category,
}: {
  page: number;
  category?: BlogCategory;
}) {
  const data = category ? await readBlogCategory(category, page) : await readBlogHome(page);
  if (page > 1 && data.cards.length === 0) notFound();
  const { featured } = data;
  const title = category ? blogCategoryLabels[category] : "Blog Gamer Perú";
  const filtered = Boolean(category);
  return (
    <main id="main-content" className={styles.shell}>
      <Breadcrumbs
        items={[
          { href: "/", title: "Inicio" },
          { href: blogListPath(), title: "Blog" },
          ...(category ? [{ href: blogListPath(category), title }] : []),
        ]}
      />
      <header className={styles.intro}>
        <div>
          <h1>{title}</h1>
          {!category && <p>{introduction}</p>}
        </div>
        <BlogSearchForm />
      </header>
      <BlogCategories category={category} home={!filtered} />
      {featured && <Feature article={featured} />}
      {data.cards.length > 0 ? (
        <section className={styles.section} aria-labelledby="blog-results">
          <h2 id="blog-results">
            {filtered ? "Artículos de la categoría" : "Artículos recientes"}
          </h2>
          <ArticleGrid cards={data.cards} />
          <BlogPagination
            page={page}
            next={data.hasNext}
            link={(value) => blogListPath(category, value)}
          />
        </section>
      ) : (
        !featured && (
          <BlogEmpty
            title={
              filtered ? "Todavía no hay artículos en esta categoría" : "Todavía no hay artículos"
            }
            description={
              filtered
                ? "Explora las demás categorías del blog."
                : "Aquí encontrarás nuestras guías, reviews y comparativas cuando estén publicadas."
            }
          />
        )
      )}
    </main>
  );
}
