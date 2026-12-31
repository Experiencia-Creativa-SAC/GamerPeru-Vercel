import { APP_CONFIG } from "@/config/app";
import { COMPANY } from "@/config/company";
import { ACTIVE_SOCIAL_LINKS } from "@/config/social-links";
import { storeWhatsAppNumber } from "@/lib/support/whatsapp";

const SITE_URL = `https://${APP_CONFIG.canonicalHost}/`;

export const storefrontPublisher = {
  "@id": `${SITE_URL}#organization`,
  "@type": "OnlineStore",
  name: COMPANY.tradeName,
  url: SITE_URL,
};

export function buildOrganizationStructuredData() {
  const whatsapp = storeWhatsAppNumber();

  return {
    "@context": "https://schema.org",
    ...storefrontPublisher,
    legalName: COMPANY.legalName,
    taxID: COMPANY.ruc,
    logo: new URL("/icons/pwa-192.png", SITE_URL).href,
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer service",
      url: new URL(COMPANY.contactPath, SITE_URL).href,
      ...(whatsapp && { name: "WhatsApp comercial", telephone: `+${whatsapp}` }),
    },
    sameAs: ACTIVE_SOCIAL_LINKS.filter(({ id }) =>
      ["instagram", "youtube", "tiktok", "x"].includes(id)
    ).map(({ href }) => href),
  };
}
