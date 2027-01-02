// @vitest-environment jsdom
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MegaMenuGrid } from "@/components/navigation/desktop-nav/mega-menu-grid";
import { MegaMenuSeries } from "@/components/navigation/desktop-nav/mega-menu-series";
import type { MegaMenuCategory } from "@/components/navigation/types";

const category: MegaMenuCategory = {
  id: "mouses",
  label: "Mouses",
  href: "/categorias/mouses",
  sections: [],
  series: [
    {
      title: "ATK",
      items: [{ href: "/productos/a9", label: "A9" }],
      more: { href: "/marcas/atk", label: "Más de ATK" },
    },
  ],
  promos: [{ title: "A9", href: "/productos/a9", image: "/images/a9.webp" }],
  contextualLinks: [{ href: "/guia", label: "Guía" }],
  tiles: [{ title: "Firmware", href: "/software/firmware", icon: "cpu" }],
};

describe("initial desktop navigation", () => {
  for (const Panel of [MegaMenuSeries, MegaMenuGrid]) {
    it(`preserves the destinations of ${Panel.name} before any interaction`, () => {
      function render(prepare: boolean) {
        const html = renderToString(
          <Panel category={category} isOpen={false} prepare={prepare} onNavigate={() => {}} />
        );
        return new DOMParser().parseFromString(html, "text/html");
      }
      const initial = render(false);
      const prepared = render(true);
      const hrefs = (doc: Document) =>
        Array.from(doc.querySelectorAll("a"), (a) => a.getAttribute("href"));
      expect(hrefs(initial)).toEqual(hrefs(prepared));
      expect(initial.querySelector("img, svg")).toBeNull();
      expect(prepared.querySelector("img, svg")).not.toBeNull();
    });
  }
});
