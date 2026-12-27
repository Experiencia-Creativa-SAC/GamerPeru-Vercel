import { COMPANY } from "@/config/company";
import type { LegalDocument } from "./types";

export const COOKIE_POLICY: LegalDocument = {
  slug: "cookies",
  eyebrow: "Legal",
  title: "Política de cookies",
  summary: `Qué cookies y almacenamiento local usa ${COMPANY.tradeName} y para qué.`,
  updatedAt: "2026-12-27",
  sections: [
    {
      id: "que-son",
      heading: "1. Qué son las cookies",
      paragraphs: [
        "Las cookies son pequeños archivos que un sitio guarda en tu navegador para recordar información entre una página y otra, como tu sesión o tu carrito.",
      ],
    },
    {
      id: "cuales-usamos",
      heading: "2. Cuáles usamos",
      paragraphs: [
        "Las cookies necesarias permiten que la tienda funcione. Si aceptas las cookies analíticas, usamos Google Analytics 4 para medir visitas e interacciones con productos, el carrito y WhatsApp. Las cookies publicitarias están desactivadas.",
        "Si autorizas las grabaciones, Microsoft Clarity registra interacciones en las páginas públicas para generar grabaciones y mapas de calor. Aplicamos enmascaramiento estricto y habilitamos solo elementos públicos revisados del catálogo, como nombres, imágenes, precios, marcas, especificaciones y textos de botones. Excluimos las búsquedas, el proceso de compra y las áreas privadas.",
      ],
      items: [
        "Sesión (sb-…-auth-token): mantiene tu sesión iniciada. Se elimina al cerrar sesión.",
        "Carrito (__Secure-gp_cart_session): recuerda tu carrito aunque no hayas iniciado sesión. Dura hasta 30 días.",
        "Sesión de pago (__Secure-gp_payment_session): te permite volver a la página de tu pedido para subir o revisar tu comprobante. Dura hasta 30 días.",
        "Medición analítica (_ga y _ga_…): ayudan a Google Analytics a distinguir visitas y sesiones cuando aceptas la medición.",
        "Grabaciones (_clck y _clsk): ayudan a Microsoft Clarity a distinguir visitas y agrupar las interacciones de una sesión cuando aceptas las grabaciones.",
      ],
    },
    {
      id: "almacenamiento-local",
      heading: "3. Almacenamiento local",
      paragraphs: [
        "Puedes aceptar o rechazar las mediciones opcionales en un único aviso, o elegir la analítica de Google Analytics y las grabaciones de Microsoft Clarity por separado. Guardamos ambas preferencias en tu navegador.",
      ],
    },
    {
      id: "terceros",
      heading: "4. Contenido de terceros",
      paragraphs: [
        "Algunas páginas incluyen videos de YouTube en su modo de privacidad mejorada (youtube-nocookie.com), que no guarda cookies hasta que reproduces el video. Al iniciar sesión con Google, Google aplica sus propias políticas.",
      ],
    },
    {
      id: "control",
      heading: "5. Cómo controlarlas",
      paragraphs: [
        "Puedes borrar o bloquear las cookies desde la configuración de tu navegador. Si bloqueas las cookies necesarias, no podrás iniciar sesión ni mantener tu carrito.",
        "Puedes cambiar tus elecciones o retirar los consentimientos de medición y de grabaciones en «Preferencias de cookies» en el pie de página.",
      ],
    },
  ],
};
