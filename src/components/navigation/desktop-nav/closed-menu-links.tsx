import type { NavLink } from "../types";

/** The inert panel exposes its destinations in the initial HTML. Pointer or
 * keyboard intent prepares the full layout before the trigger is activated. */
export function ClosedMenuLinks({ links }: { links: NavLink[] }) {
  return links.map((link, index) => (
    <a key={index} href={link.href}>
      {link.label}
    </a>
  ));
}
