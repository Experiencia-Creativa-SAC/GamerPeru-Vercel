export const BLOG_CATEGORIES = [
  "guias-de-compra",
  "reviews",
  "comparativas",
  "tecnologia",
  "gaming-competitivo",
] as const;

export type BlogCategory = (typeof BLOG_CATEGORIES)[number];

export function isBlogCategory(value: string): value is BlogCategory {
  return BLOG_CATEGORIES.some((category) => category === value);
}

export const blogCategoryLabels: Record<BlogCategory, string> = {
  "guias-de-compra": "Guías de compra",
  reviews: "Reviews",
  comparativas: "Comparativas",
  tecnologia: "Tecnología",
  "gaming-competitivo": "Gaming competitivo",
};

export const blogStatusLabels = {
  DRAFT: "Borrador",
  PUBLISHED: "Publicado",
  ARCHIVED: "Archivado",
} as const;
