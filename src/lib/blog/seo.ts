import type { Metadata } from "next";
import { APP_CONFIG } from "@/config/app";
import { storefrontPublisher } from "@/lib/seo/organization";
import { blogCategoryLabels, type BlogCategory } from "./categories";
import { blogArticlePath, blogListPath } from "./paths";

const origin = "https://" + APP_CONFIG.canonicalHost;

export function blogAbsolute(path: string) {
  return new URL(path, origin).href;
}

export function blogMetadata({
  title,
  description,
  path,
  index,
  image,
  published,
  updated,
  authorUrl,
}: {
  title: string;
  description: string;
  path: string;
  index: boolean;
  image?: { url: string; alt: string };
  published?: string;
  updated?: string;
  authorUrl?: string | null;
}): Metadata {
  const url = blogAbsolute(path);
  const fullTitle = title + " | Gamer Perú";
  const openGraph = {
    title: fullTitle,
    description,
    siteName: APP_CONFIG.name,
    locale: "es_PE",
    url,
    images: image ? [{ url: blogAbsolute(image.url), alt: image.alt }] : undefined,
  };
  return {
    title: fullTitle,
    description,
    alternates: { canonical: url },
    robots: { index, follow: true },
    openGraph: published
      ? {
          ...openGraph,
          type: "article",
          publishedTime: published,
          modifiedTime: updated,
          authors: authorUrl ? [blogAbsolute(authorUrl)] : undefined,
        }
      : { ...openGraph, type: "website" },
  };
}

export function articleBreadcrumbs(category: BlogCategory, slug: string, title: string) {
  return [
    { href: "/", title: "Inicio" },
    { href: blogListPath(), title: "Blog" },
    { href: blogListPath(category), title: blogCategoryLabels[category] },
    { href: blogArticlePath(slug), title },
  ];
}

export function blogArticleJsonLd(
  article: {
    title: string;
    summary: string;
    slug: string;
    category: BlogCategory;
    authorName: string;
    authorUrl: string | null;
    firstPublishedAt: string;
    updatedAt: string;
  },
  coverUrl?: string | null
) {
  const breadcrumbs = articleBreadcrumbs(article.category, article.slug, article.title);
  const url = blogAbsolute(blogArticlePath(article.slug));
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BlogPosting",
        "@id": url + "#articulo",
        url,
        mainEntityOfPage: url,
        headline: article.title,
        description: article.summary || undefined,
        inLanguage: APP_CONFIG.defaultLocale,
        articleSection: blogCategoryLabels[article.category],
        datePublished: article.firstPublishedAt,
        dateModified: article.updatedAt,
        image: coverUrl ? [blogAbsolute(coverUrl)] : undefined,
        author: {
          "@type": article.authorName === APP_CONFIG.name ? "Organization" : "Person",
          name: article.authorName,
          url: article.authorUrl ? blogAbsolute(article.authorUrl) : undefined,
        },
        publisher: storefrontPublisher,
      },
      {
        "@type": "BreadcrumbList",
        "@id": url + "#ruta",
        itemListElement: breadcrumbs.map(({ href, title }, i) => ({
          "@type": "ListItem",
          position: i + 1,
          name: title,
          item: blogAbsolute(href),
        })),
      },
    ],
  };
}
