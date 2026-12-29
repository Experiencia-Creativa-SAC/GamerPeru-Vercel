import { notFound } from "next/navigation";
import { ArticleContent } from "@/components/blog/article-content";
import styles from "@/components/blog/blog.module.css";
import { ArticleGrid, Breadcrumbs } from "@/components/blog/listing";
import { blogArticlePath } from "@/lib/blog/paths";
import {
  readBlogArticle,
  readBlogCatalog,
  readRelatedBlogArticles,
} from "@/lib/blog/public-reader";
import { articleBreadcrumbs, blogArticleJsonLd, blogMetadata } from "@/lib/blog/seo";
import { serializeJsonLd } from "@/lib/catalog/pdp-seo";

export const revalidate = 3600;
export function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const article = await readBlogArticle((await params).slug);
  if (!article) notFound();
  const coverUrl = article.media.find(({ id }) => id === article.cover?.assetId)?.url;
  return blogMetadata({
    title: article.seoTitle ?? article.title,
    description: article.seoDescription ?? article.summary,
    path: blogArticlePath(article.slug),
    index: true,
    image: coverUrl && article.cover ? { url: coverUrl, alt: article.cover.alt } : undefined,
    published: article.firstPublishedAt,
    updated: article.updatedAt,
    authorUrl: article.authorUrl,
  });
}

export default async function BlogArticle({ params }: Props) {
  const article = await readBlogArticle((await params).slug);
  if (!article) notFound();
  const [catalog, related] = await Promise.all([
    readBlogCatalog(article),
    readRelatedBlogArticles(article.category, article.slug),
  ]);
  const coverUrl = article.media.find(({ id }) => id === article.cover?.assetId)?.url;
  return (
    <main id="main-content" className={styles.shell}>
      <Breadcrumbs items={articleBreadcrumbs(article.category, article.slug, article.title)} />
      <ArticleContent
        article={article}
        media={article.media}
        catalog={catalog}
        publishedAt={article.firstPublishedAt}
        updatedAt={article.updatedAt}
      />
      {related.length > 0 && (
        <section className={styles.section} aria-labelledby="blog-related-articles">
          <h2 id="blog-related-articles">Artículos relacionados</h2>
          <ArticleGrid cards={related} />
        </section>
      )}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(blogArticleJsonLd(article, coverUrl)) }}
      />
    </main>
  );
}
