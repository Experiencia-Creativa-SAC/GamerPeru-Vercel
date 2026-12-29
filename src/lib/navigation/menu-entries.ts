import { BLOG_MENU_ID, TOOLS_MENU_ID } from "@/components/navigation/navigation-data";

/**
 * Canonical description of every top-level storefront menu entry.
 *
 * The menu itself is declared in NAVIGATION_CONFIG; this registry adds the operator-facing
 * metadata the admin needs to decide what to show: what the entry sells, which catalog category
 * backs it, and whether its destination is a page that exists today.
 */
export interface MenuEntryDescriptor {
  /** Matches MegaMenuCategory.id in NAVIGATION_CONFIG.primaryNav. */
  id: string;
  /** Label shown in the admin, in Spanish, regardless of the storefront label. */
  adminLabel: string;
  description: string;
  /** Category slug whose published products back this entry, when it sells something. */
  categorySlug?: string;
  /**
   * Destination pages that do not exist yet. Listing them keeps the admin honest instead of
   * letting the storefront ship navigation that resolves to 404.
   */
  missingDestinations?: string[];
  /** Entries the store does not sell yet start hidden. */
  defaultVisible: boolean;
  defaultOrder: number;
  insertBeforeSupport?: boolean;
}

export const MENU_ENTRY_DESCRIPTORS: MenuEntryDescriptor[] = [
  {
    id: "productos",
    adminLabel: "Productos",
    description: "Vitrina general con todas las colecciones.",
    defaultVisible: true,
    defaultOrder: 0,
  },
  {
    id: "mouses",
    adminLabel: "Mouses",
    description: "Mouses gaming, skates y grip tapes.",
    categorySlug: "mouses",
    defaultVisible: true,
    defaultOrder: 1,
  },
  {
    id: "teclados",
    adminLabel: "Teclados",
    description: "Teclados mecánicos y magnéticos.",
    categorySlug: "teclados",
    defaultVisible: true,
    defaultOrder: 2,
  },
  {
    id: "audio",
    adminLabel: "IEM",
    description: "Audífonos in-ear y audio para gaming.",
    categorySlug: "audio",
    defaultVisible: true,
    defaultOrder: 3,
  },
  {
    id: "mousepads",
    adminLabel: "Mousepads",
    description: "Mousepads y deskmats.",
    categorySlug: "mousepads",
    defaultVisible: true,
    defaultOrder: 4,
  },
  {
    id: TOOLS_MENU_ID,
    adminLabel: "Herramientas",
    description: "Accesos a las herramientas interactivas de GamerPerú.",
    defaultVisible: true,
    defaultOrder: 100,
    insertBeforeSupport: true,
  },
  {
    id: BLOG_MENU_ID,
    adminLabel: "Blog",
    description: "Guías, reviews y comparativas de periféricos gaming.",
    defaultVisible: true,
    defaultOrder: 101,
    insertBeforeSupport: true,
  },
  {
    id: "soporte",
    adminLabel: "Soporte",
    description: "Preguntas frecuentes, contacto, distribuidores y tienda oficial.",
    defaultVisible: true,
    defaultOrder: 5,
  },
  {
    id: "software",
    adminLabel: "Software",
    description: "Software oficial por marca, receptores 8K y firmware.",
    defaultVisible: true,
    defaultOrder: 6,
  },
];

export function getMenuEntryDescriptor(entryId: string): MenuEntryDescriptor | undefined {
  return MENU_ENTRY_DESCRIPTORS.find((entry) => entry.id === entryId);
}

export function isKnownMenuEntry(entryId: string): boolean {
  return MENU_ENTRY_DESCRIPTORS.some((entry) => entry.id === entryId);
}

/** Insert newly introduced entries without rewriting the order saved by existing stores.
 *  The admin stores contiguous positions when the operator explicitly reorders the full menu.
 */
export function orderMenuEntries<T extends MenuEntryDescriptor & { displayOrder: number }>(
  settings: readonly T[]
): T[] {
  const sorted = [...settings].sort(
    (a, b) => a.displayOrder - b.displayOrder || a.adminLabel.localeCompare(b.adminLabel)
  );
  const usesNewEntryPosition = (entry: T) =>
    entry.insertBeforeSupport && entry.displayOrder === entry.defaultOrder;
  const existing = sorted.filter((entry) => !usesNewEntryPosition(entry));
  const added = sorted.filter(usesNewEntryPosition);
  const supportIndex = existing.findIndex(
    (entry) => entry.id === "soporte" || entry.id === "software"
  );
  existing.splice(supportIndex < 0 ? existing.length : supportIndex, 0, ...added);
  return existing;
}
