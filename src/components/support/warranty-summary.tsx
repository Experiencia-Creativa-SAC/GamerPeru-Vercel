import Link from "@/components/app-link";
import { ArrowRight, CircleCheck, CircleX } from "lucide-react";
import {
  WARRANTY_CAUSES_TO_REVIEW,
  WARRANTY_EVALUATED,
  WARRANTY_STEPS,
} from "@/content/support/official-store";
import { RETURNS_PATH } from "@/content/legal/returns";
import styles from "./support-hub.module.css";

export function WarrantySummary({ headingId }: { headingId: string }) {
  return (
    <section aria-labelledby={headingId} id="garantia">
      <h2 id={headingId} className={styles.sectionTitle}>
        Garantía por defecto de fábrica
      </h2>
      <p className={styles.sectionLead}>
        Evaluamos el origen de la falla en cada caso. Si la ficha indica una garantía específica,
        consulta las condiciones de ese producto. Abrir el empaque o probar el producto para
        detectar una falla permite solicitar su revisión.
      </p>
      <div className={styles.columns}>
        <div className={styles.column}>
          <h3 className={styles.columnTitle}>Fallas que evaluamos</h3>
          <ul className={styles.checklist}>
            {WARRANTY_EVALUATED.map((item) => (
              <li key={item}>
                <CircleCheck size={18} className={styles.included} aria-hidden="true" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className={styles.column}>
          <h3 className={styles.columnTitle}>Otras posibles causas que revisamos</h3>
          <ul className={styles.checklist}>
            {WARRANTY_CAUSES_TO_REVIEW.map((item) => (
              <li key={item}>
                <CircleX size={18} className={styles.excluded} aria-hidden="true" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <ol className={styles.steps} aria-label="Cómo solicitar una revisión">
        {WARRANTY_STEPS.map((step) => (
          <li key={step.title} className={styles.step}>
            <h3 className={styles.cardTitle}>{step.title}</h3>
            <p className={styles.cardText}>{step.text}</p>
          </li>
        ))}
      </ol>
      <div className={styles.inlineLinks}>
        <Link href="/soporte/contacto" className={styles.inlineLink}>
          Solicitar una revisión
          <ArrowRight size={16} aria-hidden="true" />
        </Link>
        <Link href={RETURNS_PATH} className={styles.inlineLink}>
          Política de Cambios y Devoluciones
        </Link>
      </div>
    </section>
  );
}
