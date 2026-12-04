"use client";

import React from "react";
import { BrandGlyph } from "@/components/ui";
import { buildWhatsAppHref } from "@/lib/support/whatsapp";
import styles from "./whatsapp-button.module.css";

const SUPPORT_MESSAGE = "Hola, tengo una consulta sobre un producto de Gamer Perú.";

/**
 * Floating contact button: a person answers on WhatsApp. It replaces a chat widget that only
 * ever replied "not connected", and renders nothing until the store number is configured.
 */
export function WhatsAppButton() {
  const href = buildWhatsAppHref(SUPPORT_MESSAGE);
  if (!href) return null;

  return (
    <aside aria-label="Contacto rápido">
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={styles.button}
        aria-label="Escríbenos por WhatsApp"
        data-testid="whatsapp-button"
      >
        <BrandGlyph id="whatsapp" size={20} />
        <span className={styles.label}>WhatsApp</span>
      </a>
    </aside>
  );
}
