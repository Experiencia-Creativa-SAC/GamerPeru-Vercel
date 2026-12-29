import "server-only";
import { revalidatePath, revalidateTag } from "next/cache";
import type { BlogCategory } from "./categories";
import { blogArticlePath, blogListPath } from "./paths";

export const BLOG_INDEX_TAG = "blog:index";
export const BLOG_SITEMAP_TAG = "blog:sitemap";
export const blogArticleTag = (slug: string) => "blog:article:" + slug;
export const blogCategoryTag = (category: BlogCategory) => "blog:category:" + category;

export function revalidateBlogPublication(slug: string, categories: readonly BlogCategory[]): void {
  // A removed publication must not be served stale. Expire the cache of both the current
  // and previous category, including pagination and articles that link to the edited one.
  const affected = new Set(categories);
  const tags = [
    blogArticleTag(slug),
    BLOG_INDEX_TAG,
    BLOG_SITEMAP_TAG,
    ...[...affected].map(blogCategoryTag),
  ];
  for (const tag of tags) revalidateTag(tag, { expire: 0 });
  revalidatePath(blogArticlePath(slug));
  revalidatePath(blogListPath());
  for (const category of affected) revalidatePath(blogListPath(category));
  revalidatePath("/sitemap.xml");
}
