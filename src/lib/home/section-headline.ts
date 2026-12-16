import type { HomeSectionType } from "@/db/schema";

export const HOME_SECTION_LABELS: Record<HomeSectionType, string> = {
  brand_strip: "Carrusel de marcas",
  video_hero: "Portada con video",
  product_carousel: "Carrusel de productos",
  feature_video: "Video destacado",
  split_showcase: "Vitrina con beneficios",
  compare_slider: "Comparador de acabados",
  catalog_rail: "Fila de una categoría",
  bento_showcase: "Mosaico de imágenes",
  community_banner: "Banner de comunidad",
  trust_strip: "Franja de confianza",
};

/** The recognizable text also used to distinguish repeated sections in the editor. */
export function sectionHeadline({
  type,
  content,
}: {
  type: HomeSectionType;
  content: Record<string, unknown>;
}): string {
  const pick = (value: unknown) =>
    typeof value === "string" && value.trim() ? value.trim() : null;
  const title = Array.isArray(content.title) ? content.title.join(" ") : content.title;
  const firstItem = Array.isArray(content.items)
    ? (content.items[0] as { title?: unknown } | undefined)?.title
    : undefined;
  return (
    pick(title) ??
    pick(content.heading) ??
    pick(content.eyebrow) ??
    pick(firstItem) ??
    HOME_SECTION_LABELS[type]
  );
}
