import React from "react";
import Link from "@/components/app-link";
import styles from "./discovery-header.module.css";

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export interface DiscoveryHeaderProps {
  title: string;
  description?: string | null;
  breadcrumbs: BreadcrumbItem[];
  links?: readonly { href: string; label: string }[];
  totalProducts: number;
  unsupportedFilterNotice?: boolean;
  /**
   * Keeps the H1, breadcrumbs and count in the document for search engines and
   * assistive tech while removing them visually, so the toolbar sits directly
   * under the navbar. The unsupported-filter notice stays visible.
   */
  visuallyHidden?: boolean;
}

/**
 * Format grammatical product count string in Spanish.
 */
function formatProductCount(count: number): string {
  if (count === 1) {
    return "1 producto";
  }
  return `${count} productos`;
}

/**
 * DiscoveryHeader Component
 *
 * Editorial collection header rendering semantic H1, breadcrumb trail,
 * product count, and truthful notice if unsupported future filter parameters exist.
 */
export function DiscoveryHeader({
  title,
  description,
  breadcrumbs,
  links,
  totalProducts,
  unsupportedFilterNotice = false,
  visuallyHidden = false,
}: DiscoveryHeaderProps): React.JSX.Element {
  return (
    <header
      className={[styles.header, visuallyHidden ? styles.headerHidden : ""]
        .filter(Boolean)
        .join(" ")}
    >
      {breadcrumbs.length > 0 && (
        <nav aria-label="Breadcrumb">
          <ol className={styles.breadcrumb}>
            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1;
              return (
                <li key={crumb.label} className={styles.breadcrumbItem}>
                  {crumb.href && !isLast ? (
                    <Link href={crumb.href} className={styles.breadcrumbLink}>
                      {crumb.label}
                    </Link>
                  ) : (
                    <span
                      className={styles.breadcrumbCurrent}
                      aria-current={isLast ? "page" : undefined}
                    >
                      {crumb.label}
                    </span>
                  )}
                  {!isLast && <span className={styles.breadcrumbSeparator}>/</span>}
                </li>
              );
            })}
          </ol>
        </nav>
      )}

      <h1 className={styles.title}>{title}</h1>

      {description && <p className={styles.description}>{description}</p>}
      {links?.length ? (
        <nav className={styles.editorialLinks} aria-label="Explorar el catálogo">
          {links.map(({ href, label }) => (
            <Link key={href} href={href}>
              {label}
            </Link>
          ))}
        </nav>
      ) : null}

      {unsupportedFilterNotice && (
        <div className={styles.unsupportedNotice} role="status">
          <span>
            Este filtro aún no está disponible. Mostrando todos los productos de esta categoría.
          </span>
        </div>
      )}

      <div className={styles.toolbar}>
        <span className={styles.productCount} data-testid="product-count">
          {formatProductCount(totalProducts)}
        </span>
      </div>
    </header>
  );
}
