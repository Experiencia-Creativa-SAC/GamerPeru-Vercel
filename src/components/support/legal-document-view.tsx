"use client";

import React from "react";
import { m, useReducedMotion } from "framer-motion";
import type { LegalDocument } from "@/content/legal/types";
import { SupportAsideCard, SupportShell } from "./support-shell";
import styles from "./legal-document-view.module.css";

const DATE_FORMAT = new Intl.DateTimeFormat("es-PE", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/**
 * Legal page in the support frame: massive header, the text in a reading column capped near
 * 70 characters, and the table of contents in the sticky side column. The body fades in once
 * the header has settled.
 */
export function LegalDocumentView({
  document,
  animate = true,
}: {
  document: LegalDocument;
  animate?: boolean;
}) {
  const reduceMotion = useReducedMotion();
  const updated = DATE_FORMAT.format(new Date(`${document.updatedAt}T00:00:00Z`));

  return (
    <SupportShell
      hero={{
        eyebrow: document.eyebrow,
        title: document.title,
        description: document.summary,
        meta: `Última actualización: ${updated}`,
        animate,
      }}
      aside={
        <nav aria-label="Contenido del documento" className={styles.tocNav}>
          <SupportAsideCard title="En esta página" text="Ve directo a la sección que buscas.">
            <ol className={styles.tocList}>
              {document.sections.map((section) => (
                <li key={section.id}>
                  <a href={`#${section.id}`} className={styles.tocLink}>
                    {section.heading.replace(/^\d+\.\s*/, "")}
                  </a>
                </li>
              ))}
            </ol>
          </SupportAsideCard>
        </nav>
      }
    >
      <m.article
        className={styles.prose}
        initial={!animate || reduceMotion ? false : { opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1], delay: 0.2 }}
      >
        {document.sections.map((section) => (
          <section key={section.id} id={section.id} className={styles.section}>
            <h2>{section.heading}</h2>
            {section.paragraphs?.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
            {section.items && (
              <ul>
                {section.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}
            {section.links?.map(({ label, href }) => (
              <p key={href}>
                <a href={href}>{label}</a>
              </p>
            ))}
          </section>
        ))}
      </m.article>
    </SupportShell>
  );
}
