/** Editorial labels for the commercial SEO priority pages. Slugs remain the catalog URLs. */
const productTitles: Readonly<Record<string, string>> = {
  "atk-a9-plus-2-0": "Mouse ATK A9 Plus 2.0 inalámbrico",
  "atk-a9-pro-max-white": "Mouse ATK A9 Pro Max White 8K",
  "mchose-a7-v3-pro": "Mouse MCHOSE A7 V3 Pro+ inalámbrico",
  "mchose-k7-v2-ultra": "Mouse MCHOSE K7 V2 Ultra+ 8K",
  "mchose-k7-v2-ultra-white-gold": "Mouse MCHOSE K7 V2 Ultra+ White Gold",
  "atk-99g-air-xsoft-mouse-pad-green": "Mousepad ATK 99G Air XSoft Green",
  "atk-anime-reverie-pink-mouse-pad": "Mousepad ATK Reverie Pink",
  "atk-sky-xsoft": "Mousepad ATK Sky XSoft",
  "x-raypad-jade-air": "Skates X-Raypad Jade Air de PTFE",
  "x-raypad-obsidian-air-pro": "Skates X-Raypad Obsidian Air Pro",
};

type EditorialLink = { href: string; label: string };
type CommercialBrand = {
  name: string;
  title: string;
  intro: string;
  links: readonly EditorialLink[];
};

const brands: Readonly<Record<string, CommercialBrand>> = {
  atk: {
    name: "ATK",
    title: "ATK en Perú: mouses, teclados y mousepads",
    intro:
      "Compara periféricos ATK disponibles en GamerPerú. Explora la familia A9 y elige un mousepad según su superficie, tamaño y variante.",
    links: [
      { href: "/categorias/mouses", label: "Mouses gaming" },
      { href: "/categorias/mousepads", label: "Mousepads gaming" },
    ],
  },
  mchose: {
    name: "MCHOSE",
    title: "MCHOSE en Perú: mouses y teclados gaming",
    intro:
      "Explora mouses y teclados MCHOSE en GamerPerú. Compara el A7 V3 Pro+ y el K7 V2 Ultra+ por su forma, opciones de conexión y variantes.",
    links: [
      { href: "/categorias/mouses", label: "Mouses gaming" },
      { href: "/guia-de-compra/mouses", label: "Cómo elegir un mouse gaming" },
    ],
  },
  "x-raypad": {
    name: "X-Raypad",
    title: "Skates X-Raypad en Perú: Jade Air y Obsidian",
    intro:
      "Compara los skates X-Raypad Jade Air y Obsidian Air Pro por material y tipo de superficie. Revisa las fichas para elegir el deslizamiento de tu mouse.",
    links: [
      { href: "/categorias/accesorios", label: "Accesorios y skates" },
      { href: "/guia-de-compra/mousepads", label: "Cómo elegir un mousepad" },
    ],
  },
};

const guides: Readonly<Record<string, EditorialLink>> = {
  mouses: { href: "/guia-de-compra/mouses", label: "Cómo elegir un mouse gaming" },
  mousepads: { href: "/guia-de-compra/mousepads", label: "Cómo elegir un mousepad gaming" },
  teclados: { href: "/guia-de-compra/teclados", label: "Cómo elegir un teclado gaming" },
  accesorios: { href: "/guia-de-compra/mousepads", label: "Guía de superficies para mousepads" },
};

// The K7 Ultra+, Sky XSoft and Obsidian already link to alternatives in their published stories.
const related: Readonly<Record<string, readonly string[]>> = {
  "atk-a9-plus-2-0": ["atk-a9-pro-max-white"],
  "atk-a9-pro-max-white": ["atk-a9-plus-2-0"],
  "mchose-a7-v3-pro": ["mchose-k7-v2-ultra"],
  "atk-99g-air-xsoft-mouse-pad-green": ["atk-anime-reverie-pink-mouse-pad", "atk-sky-xsoft"],
  "atk-anime-reverie-pink-mouse-pad": ["atk-sky-xsoft"],
  "x-raypad-jade-air": ["x-raypad-obsidian-air-pro"],
};

export function getCommercialProductTitle(slug: string) {
  return Object.hasOwn(productTitles, slug) ? productTitles[slug] : undefined;
}

export function getCommercialBrand(slug: string) {
  return Object.hasOwn(brands, slug) ? brands[slug] : undefined;
}

export function getCommercialBuyingGuide(categorySlug: string) {
  return Object.hasOwn(guides, categorySlug) ? guides[categorySlug] : undefined;
}

export function getCommercialRelatedSlugs(slug: string): readonly string[] {
  return Object.hasOwn(related, slug) ? (related[slug] ?? []) : [];
}
