import type { Metadata } from "next";
import { SupportAsideCard, SupportShell } from "@/components/support/support-shell";
import { complaintsAvailable, complaintsProvider } from "@/lib/complaints/config";
import { ComplaintForm } from "./complaint-form";
import styles from "./complaints.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Libro de Reclamaciones",
  description: "Registra una queja o un reclamo y obtén tu constancia.",
  robots: { index: false, follow: true },
};

export default function ComplaintsPage() {
  const provider = complaintsProvider();
  return (
    <SupportShell
      hero={{
        eyebrow: "Legal",
        title: "Libro de Reclamaciones",
        description:
          "Puedes usar el Libro de Reclamaciones para presentar una queja o un reclamo y conservar una copia de la hoja.",
        animate: false,
      }}
      aside={
        <SupportAsideCard title="Datos del proveedor" text={provider.name}>
          <address className={styles.address}>
            <span>RUC {provider.ruc}</span>
            <span>{provider.address}</span>
            <a href={"mailto:" + provider.email}>{provider.email}</a>
          </address>
          <h3>Libro de Respaldo</h3>
          <p>
            {provider.contingency ||
              "Si el formulario no está disponible, solicita al proveedor indicaciones para acceder al Libro de Respaldo."}
          </p>
        </SupportAsideCard>
      }
    >
      {complaintsAvailable() ? (
        <ComplaintForm requestKey={crypto.randomUUID()} />
      ) : (
        <p role="status">
          El registro virtual no está disponible. Usa el canal de contacto para solicitar el Libro
          de Respaldo.
        </p>
      )}
    </SupportShell>
  );
}
