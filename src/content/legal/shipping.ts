import { RETURNS_PATH } from "./returns";
import type { LegalDocument } from "./types";

export const SHIPPING_PATH = "/legal/envios";

export const SHIPPING_POLICY: LegalDocument = {
  slug: "envios",
  eyebrow: "Legal",
  title: "Política de envíos",
  summary:
    "Conoce las opciones de entrega de Gamer Perú en Lima y Callao, los envíos a provincias y cómo coordinar el recojo de tu pedido.",
  updatedAt: "2026-12-30",
  sections: [
    {
      id: "delivery-programado",
      heading: "1. Delivery programado",
      paragraphs: [
        "Dinsides Courier realiza el reparto programado en los distritos y sectores habilitados de Lima y Callao y en algunos sectores de Huarochirí. Al indicar tu dirección y sector en el checkout puedes consultar la tarifa y la fecha estimada según los días de reparto y el cierre vigente.",
        "La entrega es a puerta calle. En zonas restringidas se puede coordinar un punto de encuentro. Si tu dirección no tiene una tarifa disponible, consulta la cobertura y el costo con nosotros antes de pagar.",
      ],
    },
    {
      id: "delivery-urgente",
      heading: "2. Delivery urgente",
      paragraphs: [
        "Gamer Perú coordina el envío urgente con Dinsides según la dirección, la disponibilidad y el horario acordado. El checkout aplica a la tarifa del destino el recargo vigente por urgencia. Confirma el horario antes de pagar.",
        "El checkout muestra el pago por adelantado con Yape, Plin o transferencia. Para delivery programado y urgente con tarifa calculada, también puedes elegir contraentrega y pagar por adelantado el costo completo del delivery a Gamer Perú. Al verificar el adelanto completo, confirmamos el pedido y asignamos los productos si siguen disponibles. Al recibirlos, pagas a Dinsides únicamente el importe de los productos.",
      ],
    },
    {
      id: "delivery-express",
      heading: "3. Delivery Express",
      paragraphs: [
        "Coordina primero con Gamer Perú mediante el botón de WhatsApp de la ficha del producto. Si hay disponibilidad, puedes solicitar un motorizado para ese mismo día mediante un servicio de tu elección, como DiDi o inDrive.",
        "Pagas el producto a Gamer Perú por Yape. Entregamos el pedido al motorizado una vez verificado el pago. El servicio que contratas determina la cobertura, el tiempo estimado y la tarifa del viaje, que pagas directamente al motorizado. El recargo de delivery urgente corresponde a la modalidad con Dinsides.",
      ],
    },
    {
      id: "provincias",
      heading: "4. Envíos a provincias mediante agencia",
      paragraphs: [
        "Coordina el destino y la agencia con Gamer Perú. El costo mostrado como «Traslado hasta la agencia» corresponde al tramo que realiza Dinsides hasta la agencia de despacho. El flete a provincia se cotiza por separado.",
        "Antes de confirmar el envío, consulta la cobertura, el plazo estimado y las condiciones de pago del flete para la agencia acordada. La agencia se encarga del transporte hacia el destino.",
      ],
    },
    {
      id: "recojo-presencial",
      heading: "5. Recojo presencial",
      paragraphs: [
        "El recojo presencial es gratuito y lo coordina directamente Gamer Perú. Confirma la disponibilidad, el punto y el horario con nosotros antes de acudir. Si eliges pagar al recoger, abonas el importe de los productos en el punto acordado.",
      ],
    },
    {
      id: "seguimiento-e-incidencias",
      heading: "6. Seguimiento e incidencias de entrega",
      paragraphs: [
        "Consulta el estado en la página de tu pedido. Si compraste con una cuenta, puedes encontrarlo en Mis pedidos. Si coordinaste por WhatsApp o necesitas el código de seguimiento de la agencia, escríbenos con el número de pedido o la referencia de la compra.",
        "Si el pedido se retrasa, figura como entregado y no lo recibiste, o llega dañado o incompleto, comunícate con nosotros a través del WhatsApp oficial o del formulario de Contacto. Indica el número de pedido y describe lo ocurrido. Si tienes fotos que ayuden a revisar el caso, puedes compartirlas por WhatsApp. Gamer Perú revisará la incidencia contigo y, cuando corresponda, coordinará con el operador logístico.",
      ],
      links: [
        { label: "Canales oficiales de atención", href: "/soporte/contacto" },
        { label: "Política de Cambios y Devoluciones", href: RETURNS_PATH },
      ],
    },
  ],
};
