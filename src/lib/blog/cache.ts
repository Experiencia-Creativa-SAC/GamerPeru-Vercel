import "server-only";
import { revalidatePath, revalidateTag } from "next/cache";

export const BLOG_INDEX_TAG = "blog:index";
export const blogArticleTag = (slug: string) => "blog:article:" + slug;

// Blog lists, related articles, and the future sitemap reader carry BLOG_INDEX_TAG.
export function revalidateBlogPublication(slug: string, categories: readonly string[]): void {
  revalidateTag(blogArticleTag(slug), { expire: 0 });
  revalidateTag(BLOG_INDEX_TAG, { expire: 0 });
  revalidatePath("/blog/" + slug);
  revalidatePath("/blog");
  for (const category of new Set(categories)) revalidatePath("/blog/categoria/" + category);
  revalidatePath("/sitemap.xml");
}
