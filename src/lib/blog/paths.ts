import type { BlogCategory } from "./categories";

export const BLOG_PAGE_SIZE = 9;
export const BLOG_MAX_PAGE = 200;
export const BLOG_MAX_SEARCH_PAGE = 20;
export const BLOG_SEARCH_LENGTH = 80;

export function blogListPath(category?: BlogCategory, page = 1) {
  const base = category ? "/blog/categoria/" + category : "/blog";
  return page === 1 ? base : base + "/pagina/" + page;
}

export function blogArticlePath(slug: string) {
  return "/blog/" + slug;
}

export function parseBlogPage(value: unknown, max = BLOG_MAX_PAGE): number | null {
  if (typeof value !== "string" || !/^[1-9][0-9]{0,2}$/.test(value)) return null;
  const page = Number(value);
  return page <= max ? page : null;
}

export function parseBlogSearch(value: unknown): string | null {
  if (typeof value !== "string" || value.length > BLOG_SEARCH_LENGTH) return null;
  const query = value.trim().replace(/\s+/g, " ");
  if (query.length < 3 || !/[\p{L}\p{N}]{3}/u.test(query) || /[\p{Cc}\p{Cf}]/u.test(value))
    return null;
  return query;
}
