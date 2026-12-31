import { COMPANY } from "@/config/company";
import { RETURNS_PATH } from "./returns";
import { SHIPPING_PATH } from "./shipping";
import type { LegalDocument } from "./types";

export const TERMS_OF_SERVICE: LegalDocument = {
  slug: "terminos",
  eyebrow: "Legal",
  title: "Términos de servicio",
  summary: `Las condiciones para comprar en ${COMPANY.tradeName}, marca comercial de ${COMPANY.legalName} (RUC ${COMPANY.ruc}).`,
  updatedAt: "2026-12-31",
  sections: [
    {
      id: "aceptacion",
      heading: "1. Aceptación",
      paragraphs: [
        `Al usar ${COMPANY.tradeName} o realizar una compra aceptas estos términos. Si no estás de acuerdo con ellos, te pedimos no usar la tienda.`,
      ],
    },
    {
      id: "cuenta",
      heading: "2. Tu cuenta",
      paragraphs: [
        "Puedes comprar con o sin cuenta. Si creas una, eres responsable de mantener la confidencialidad de tu acceso y de que tus datos sean correctos.",
      ],
    },
    {
      id: "precios",
      heading: "3. Productos y precios",
      paragraphs: [
        "Los precios se muestran en soles (S/). Hacemos lo posible por que la información de cada producto sea exacta; si detectamos un error evidente de precio o descripción antes de confirmar tu pago, te contactaremos para corregirlo o anular el pedido sin costo para ti.",
        "La disponibilidad de cada producto se indica en su página y puede cambiar sin previo aviso.",
      ],
    },
    {
      id: "pedidos-y-pagos",
      heading: "4. Pedidos y pagos",
      paragraphs: [
        "El checkout muestra los medios de pago en soles según la entrega. Puedes pagar por adelantado con Yape, Plin o transferencia bancaria. Para delivery programado o urgente con tarifa calculada puedes elegir contraentrega. Si eliges recojo presencial, también puedes pagar al recoger.",
        "El carrito y la solicitud por WhatsApp no reservan stock. Coordina por el WhatsApp oficial y consulta el estado y las instrucciones aplicables en la página de tu pedido. Para confirmar un pedido con pago por adelantado, verificamos el importe completo y asignamos las unidades si siguen disponibles. Enviar el comprobante no confirma el pago. Si el pago no puede verificarse, el pedido puede cancelarse. Si pagas al recoger, confirma la disponibilidad, el punto y el horario antes de acudir.",
        "Si ya enviaste un pago y el producto figura agotado, contáctanos con el número de pedido para que revisemos el pago y la disponibilidad y te indiquemos cómo resolver el caso.",
      ],
      links: [{ label: "Canales oficiales de atención", href: "/soporte/contacto" }],
    },
    {
      id: "envios",
      heading: "5. Entregas",
      paragraphs: [
        "En contraentrega pagas a Gamer Perú el costo completo del delivery por adelantado. Cuando lo verificamos y hay stock disponible, confirmamos el pedido y asignamos los productos. Al recibirlos, pagas a Dinsides únicamente el importe de los productos. Para provincias, los S/5 vigentes cubren solo el traslado hasta la agencia. El flete provincial se cotiza por separado. En Delivery Express pagas el transporte directamente al motorizado. El delivery urgente con Dinsides es una modalidad distinta de Express.",
      ],
      links: [{ label: "Política de envíos", href: SHIPPING_PATH }],
    },
    {
      id: "cambios-y-devoluciones",
      heading: "6. Cambios, devoluciones, garantías y reclamos",
      paragraphs: [
        "Consulta nuestra política para solicitar un cambio, una devolución o una revisión por defecto. Las condiciones de garantía indicadas en la ficha se aplican al producto correspondiente, con los derechos que reconoce el Código de Protección y Defensa del Consumidor (Ley N.º 29571).",
      ],
      links: [{ label: "Política de Cambios y Devoluciones", href: RETURNS_PATH }],
    },
    {
      id: "propiedad",
      heading: "7. Propiedad intelectual",
      paragraphs: [
        "Las marcas, nombres comerciales y logotipos de los productos pertenecen a sus respectivos titulares. El diseño y los contenidos propios de la tienda no pueden reproducirse sin autorización.",
      ],
    },
    {
      id: "ley",
      heading: "8. Ley aplicable",
      paragraphs: [
        "Estos términos se rigen por las leyes de la República del Perú.",
        "Podemos actualizarlos; la versión vigente es la publicada en esta página con su fecha de actualización.",
      ],
    },
  ],
};
