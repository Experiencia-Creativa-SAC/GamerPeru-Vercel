export const BLOG_CATEGORIES = [
  "guias-de-compra",
  "reviews",
  "comparativas",
  "tecnologia",
  "gaming-competitivo",
] as const;

export const blogCategoryLabels: Record<(typeof BLOG_CATEGORIES)[number], string> = {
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
