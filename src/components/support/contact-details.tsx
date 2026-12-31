import React from "react";
import { Clock, Mail, MessageCircle, ShieldCheck } from "lucide-react";
import { BrandGlyph } from "@/components/ui";
import { COMPANY } from "@/config/company";
import { ACTIVE_SOCIAL_LINKS } from "@/config/social-links";
import { storeWhatsAppNumber } from "@/lib/support/whatsapp";
import styles from "./contact-details.module.css";
import { Reveal } from "./reveal";

/** Company facts beside the contact form. Only configured channels are listed. */
export function ContactDetails({ revealDelay = 0 }: { revealDelay?: number }) {
  const whatsapp = storeWhatsAppNumber();
  const socials = ACTIVE_SOCIAL_LINKS;

  const rows = [
    whatsapp && {
      icon: MessageCircle,
      label: "WhatsApp comercial",
      value: `+${whatsapp}`,
      href: `https://wa.me/${whatsapp}`,
    },
    COMPANY.contactEmail && {
      icon: Mail,
      label: "Correo",
      value: COMPANY.contactEmail,
      href: `mailto:${COMPANY.contactEmail}`,
    },
    COMPANY.serviceHours && { icon: Clock, label: "Horario", value: COMPANY.serviceHours },
  ].filter(Boolean) as { icon: typeof Mail; label: string; value: string; href?: string }[];

  return (
    <Reveal className={styles.reveal} delay={revealDelay}>
      <div className={styles.details}>
        <div>
          <h2 className={styles.heading}>Hablemos</h2>
          <p className={styles.text}>
            Usa el WhatsApp comercial para consultas sobre productos, pedidos y pagos. Si elegiste
            recojo, confirma por ese canal el punto y el horario antes de ir. El domicilio fiscal es
            de uso administrativo.
          </p>
        </div>

        {rows.length > 0 && (
          <ul className={styles.channels}>
            {rows.map((row) => (
              <li key={row.label} className={styles.channel}>
                <span className={styles.channelIcon} aria-hidden="true">
                  <row.icon size={18} />
                </span>
                <span className={styles.channelBody}>
                  <span className={styles.channelLabel}>{row.label}</span>
                  {row.href ? (
                    <a
                      href={row.href}
                      className={styles.channelValue}
                      {...(row.href.startsWith("http")
                        ? { target: "_blank", rel: "noopener noreferrer" }
                        : {})}
                    >
                      {row.value}
                    </a>
                  ) : (
                    <span className={styles.channelValue}>{row.value}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}

        {socials.length > 0 && (
          <ul className={styles.socials} aria-label="Redes sociales de Gamer Perú">
            {socials.map((link) => (
              <li key={link.id}>
                <a
                  href={link.href}
                  className={styles.social}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${link.label} de Gamer Perú`}
                >
                  <BrandGlyph id={link.id} size={18} />
                </a>
              </li>
            ))}
          </ul>
        )}

        <p className={styles.company}>
          <ShieldCheck size={16} aria-hidden="true" />
          <span>{`${COMPANY.tradeName} es una marca comercial de ${COMPANY.legalName} (RUC ${COMPANY.ruc}).`}</span>
        </p>
      </div>
    </Reveal>
  );
}
