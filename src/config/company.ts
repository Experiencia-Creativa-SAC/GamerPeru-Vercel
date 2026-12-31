import { APP_CONFIG } from "@/config/app";

/**
 * Public company details shown on the support and legal pages.
 *
 * Include only details approved for publication. WhatsApp and social profiles are configured
 * separately.
 */
export const COMPANY = {
  legalName: "Experiencia Creativa S.A.C.",
  tradeName: APP_CONFIG.name,
  ruc: "20602218725",
  contactPath: "/soporte/contacto",
  /** Public inbox for customers, e.g. hola@gamerperu.com. */
  contactEmail: "",
  /** Customer service hours, e.g. "Lunes a sábado, 10:00 a 19:00". */
  serviceHours: "",
} as const;
