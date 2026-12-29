"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "@/components/app-link";
import { AnimatePresence, m, useReducedMotion, type Transition } from "framer-motion";
import { ArrowRight, ChevronDown, HelpCircle, User, X } from "lucide-react";
import { Icon, IconButton } from "@/components/ui";
import { BrandMark } from "../brand-mark";
import type { MegaMenuCategory, MegaMenuSection } from "../types";
import styles from "./mobile-drawer.module.css";

const PANEL_TRANSITION: Transition = { type: "spring", stiffness: 420, damping: 40, mass: 0.9 };
const ACCORDION_TRANSITION: Transition = { duration: 0.28, ease: [0.22, 1, 0.36, 1] };

export interface MobileDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  items: MegaMenuCategory[];
  accountHref?: string;
  supportHref?: string;
}

/** Link groups of a category: its series first (the models), then its browse-by sections. */
function categoryGroups(category: MegaMenuCategory): MegaMenuSection[] {
  const contextual = category.contextualLinks ?? [];
  return [
    ...(contextual.length ? [{ title: "Herramientas", items: contextual }] : []),
    ...(category.series ?? []),
    ...category.sections,
  ].filter((group) => group.items.length > 0);
}

/**
 * Side drawer for narrow screens. It is a native modal dialog (focus containment, Escape and the
 * inert background come from the platform) whose panel is animated by Framer Motion; the dialog
 * only closes once the panel has finished leaving, so focus can return to the opener.
 */
export function MobileDrawer({
  isOpen,
  onClose,
  items,
  accountHref = "/cuenta",
  supportHref = "/ayuda",
}: MobileDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const prefersReducedMotion = useReducedMotion();
  const [isVisible, setIsVisible] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const requestClose = useCallback(() => setIsVisible(false), []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) dialog.showModal();
      setIsVisible(true);
    } else {
      setIsVisible(false);
    }
  }, [isOpen]);

  const handleExitComplete = () => {
    if (dialogRef.current?.open) dialogRef.current.close();
    setExpandedId(null);
    onClose();
  };

  const handleCancel = (event: React.SyntheticEvent<HTMLDialogElement, Event>) => {
    event.preventDefault();
    requestClose();
  };

  const handleBackdropClick = (event: React.MouseEvent<HTMLDialogElement>) => {
    if (event.target === dialogRef.current) requestClose();
  };

  const panelTransition = prefersReducedMotion ? { duration: 0 } : PANEL_TRANSITION;
  const accordionTransition = prefersReducedMotion ? { duration: 0 } : ACCORDION_TRANSITION;

  return (
    <dialog
      ref={dialogRef}
      className={[styles.dialog, isVisible ? styles.open : ""].filter(Boolean).join(" ")}
      onCancel={handleCancel}
      onClick={handleBackdropClick}
      aria-label="Menú de navegación móvil"
    >
      <AnimatePresence onExitComplete={handleExitComplete}>
        {isVisible && (
          <m.div
            key="drawer-panel"
            className={styles.drawerPanel}
            role="document"
            initial={{ x: "-100%" }}
            animate={{ x: 0 }}
            exit={{ x: "-100%" }}
            transition={panelTransition}
          >
            <div className={styles.drawerHeader}>
              <BrandMark onClick={requestClose} />
              <IconButton
                icon={X}
                iconSize="md"
                variant="ghost"
                aria-label="Cerrar navegación"
                onClick={requestClose}
              />
            </div>

            <nav className={styles.drawerContent} aria-label="Categorías principales">
              {items.map((category) => {
                const groups = categoryGroups(category);
                if (!category.menuLayout && groups.length === 0 && !category.tiles?.length) {
                  return (
                    <div key={category.id} className={styles.categoryGroup}>
                      <Link
                        href={category.href}
                        className={styles.groupSummary}
                        onClick={requestClose}
                      >
                        {category.label}
                      </Link>
                    </div>
                  );
                }
                const isExpanded = expandedId === category.id;
                const sectionId = `drawer-cat-${category.id}`;

                return (
                  <div key={category.id} className={styles.categoryGroup}>
                    <button
                      type="button"
                      className={styles.groupSummary}
                      aria-expanded={isExpanded}
                      aria-controls={sectionId}
                      onClick={() => setExpandedId(isExpanded ? null : category.id)}
                    >
                      <span>{category.label}</span>
                      <m.span
                        className={styles.groupChevron}
                        initial={false}
                        animate={{ rotate: isExpanded ? 180 : 0 }}
                        transition={accordionTransition}
                      >
                        <Icon icon={ChevronDown} size="sm" aria-hidden="true" />
                      </m.span>
                    </button>

                    <AnimatePresence initial={false}>
                      {isExpanded && (
                        <m.div
                          id={sectionId}
                          className={styles.accordion}
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={accordionTransition}
                        >
                          <div className={styles.accordionInner}>
                            {category.showOverviewLink !== false && (
                              <Link
                                href={category.href}
                                className={styles.viewAll}
                                onClick={requestClose}
                              >
                                <span>Ver todo en {category.label}</span>
                                <Icon icon={ArrowRight} size="sm" aria-hidden="true" />
                              </Link>
                            )}

                            {groups.map((group) => (
                              <div key={group.title} className={styles.linkGroup}>
                                {(groups.length > 1 || group.title !== category.label) && (
                                  <p className={styles.linkGroupTitle}>{group.title}</p>
                                )}
                                <ul className={styles.subList}>
                                  {group.items.map((item) => (
                                    <li key={item.href + item.label}>
                                      <Link
                                        href={item.href}
                                        className={styles.subLink}
                                        onClick={requestClose}
                                      >
                                        {item.label}
                                      </Link>
                                      {item.description && category.showOverviewLink === false && (
                                        <small className={styles.subLinkDescription}>
                                          {item.description}
                                        </small>
                                      )}
                                      {!!item.children?.length && (
                                        <ul
                                          className={styles.nestedList}
                                          aria-label={`Tipos de ${item.label}`}
                                        >
                                          {item.children.map((child) => (
                                            <li key={child.href}>
                                              <Link
                                                href={child.href}
                                                className={styles.subLink}
                                                onClick={requestClose}
                                              >
                                                {child.label}
                                              </Link>
                                            </li>
                                          ))}
                                        </ul>
                                      )}
                                    </li>
                                  ))}
                                </ul>
                                {group.more && (
                                  <Link
                                    href={group.more.href}
                                    className={styles.viewAll}
                                    onClick={requestClose}
                                  >
                                    {group.more.label}
                                    <Icon icon={ArrowRight} size="sm" aria-hidden="true" />
                                  </Link>
                                )}
                              </div>
                            ))}
                          </div>
                        </m.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </nav>

            <div className={styles.drawerFooter}>
              <div className={styles.footerRow}>
                <Link href={accountHref} className={styles.footerLink} onClick={requestClose}>
                  <Icon icon={User} size="md" aria-hidden="true" />
                  <span>Mi cuenta</span>
                </Link>
                <span className={styles.currencyBadge} aria-label="Moneda: Soles Peruanos">
                  PEN (S/)
                </span>
              </div>

              <div className={styles.footerRow}>
                <Link href={supportHref} className={styles.footerLink} onClick={requestClose}>
                  <Icon icon={HelpCircle} size="md" aria-hidden="true" />
                  <span>Centro de ayuda</span>
                </Link>
              </div>
            </div>
          </m.div>
        )}
      </AnimatePresence>
    </dialog>
  );
}
