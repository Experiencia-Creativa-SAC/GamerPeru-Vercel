import { notFound } from "next/navigation";
import styles from "@/components/blog/blog.module.css";
import {
  ArticleGrid,
  BlogCategories,
  BlogEmpty,
  BlogPagination,
  BlogSearchForm,
  Breadcrumbs,
} from "@/components/blog/listing";
import {
  BLOG_MAX_SEARCH_PAGE,
  blogListPath,
  parseBlogPage,
  parseBlogSearch,
} from "@/lib/blog/paths";
import { searchPublishedBlog } from "@/lib/blog/public-reader";
import { blogMetadata } from "@/lib/blog/seo";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const metadata = blogMetadata({
  title: "Buscar en el blog",
  description: "Encuentra guías, reviews y comparativas de periféricos gaming.",
  path: "/blog/buscar",
  index: false,
});

export default async function BlogSearch({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; page?: string | string[] }>;
}) {
  const { q, page: raw } = await searchParams;
  const query = parseBlogSearch(q);
  const page = raw === undefined ? 1 : parseBlogPage(raw, BLOG_MAX_SEARCH_PAGE);
  if (!page) notFound();
  const results = query ? await searchPublishedBlog(query, page) : null;
  const link = (value: number) =>
    "/blog/buscar?" +
    new URLSearchParams({ q: query ?? "", ...(value > 1 ? { page: String(value) } : {}) });
  return (
    <main id="main-content" className={styles.shell}>
      <Breadcrumbs
        items={[
          { href: "/", title: "Inicio" },
          { href: blogListPath(), title: "Blog" },
          { href: "/blog/buscar", title: "Buscar" },
        ]}
      />
      <header className={styles.intro}>
        <h1>Buscar artículos</h1>
        <BlogSearchForm query={query ?? undefined} />
      </header>
      <BlogCategories />
      {results?.cards.length ? (
        <section className={styles.section} aria-labelledby="blog-search-results">
          <h2 id="blog-search-results">Resultados</h2>
          <ArticleGrid cards={results.cards} />
          <BlogPagination page={page} next={results.hasNext} link={link} />
        </section>
      ) : (
        <BlogEmpty
          search
          title={results ? "No encontramos artículos" : "Encuentra un artículo"}
          description={
            results
              ? "Prueba con otro término o explora las categorías."
              : "Escribe al menos tres caracteres para buscar en el blog."
          }
        />
      )}
    </main>
  );
}
