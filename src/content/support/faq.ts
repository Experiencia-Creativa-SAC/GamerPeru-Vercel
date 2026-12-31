import { RETURNS_PATH } from "@/content/legal/returns";
import { SHIPPING_PATH } from "@/content/legal/shipping";

/**
 * Storefront FAQ. Answers describe how the store works today and make no delivery-time,
 * stock or warranty promises (see docs/design/GLOBAL_NAVIGATION_IMPLEMENTATION.md, content
 * boundary). Anything that depends on a case points the customer to the contact page.
 */

export interface FaqItem {
  id: string;
  question: string;
  answer: string[];
  link?: { href: string; label: string };
}

export interface FaqGroup {
  id: string;
  title: string;
  items: FaqItem[];
}

export const FAQ_GROUPS: FaqGroup[] = [
  {
    id: "compras",
    title: "Compras",
    items: [
      {
        id: "como-comprar",
        question: "¿Cómo hago un pedido?",
        answer: [
          "Elige el producto y la variante, añádelos al carrito y registra tu solicitud en el checkout. Usa el WhatsApp oficial para coordinar la entrega y el pago. En la página de tu pedido puedes consultar el estado y, si corresponde, las instrucciones de pago y el envío del comprobante.",
        ],
      },
      {
        id: "metodos-de-pago",
        question: "¿Qué métodos de pago aceptan?",
        answer: [
          "Puedes pagar en soles por adelantado con Yape, Plin o transferencia bancaria. El checkout muestra las opciones según la entrega. Para recojo presencial también puedes elegir pagar al recoger, previa coordinación.",
          "Para delivery programado o urgente con tarifa calculada puedes elegir contraentrega. Pagas a Gamer Perú el costo completo del delivery por adelantado y a Dinsides solo el importe de los productos al recibirlos.",
        ],
      },
      {
        id: "confirmacion-del-pago",
        question: "¿Cuándo queda confirmado mi pago?",
        answer: [
          "Nuestro equipo verifica que el pago completo acordado haya llegado. En contraentrega, verificamos el adelanto completo del delivery. Si hay stock, al verificar el importe confirmamos el pedido y asignamos los productos.",
          "Agregar productos al carrito, enviar una solicitud por WhatsApp o subir un comprobante no confirma el pago ni reserva los productos.",
          "Si ya enviaste un pago y el producto figura agotado, comunícate con el equipo con el número de pedido para que revise el caso.",
        ],
      },
      {
        id: "comprar-sin-cuenta",
        question: "¿Necesito una cuenta para comprar?",
        answer: [
          "No es obligatorio. Con una cuenta guardas tus direcciones, ves el historial de tus pedidos y puedes guardar productos en Favoritos.",
        ],
      },
    ],
  },
  {
    id: "envios",
    title: "Envíos",
    items: [
      {
        id: "envios",
        question: "¿Hacen envíos?",
        answer: [
          "Sí. Para provincias, los S/5 vigentes cubren solo el traslado hasta la agencia. El flete provincial se cotiza por separado. Si eliges Delivery Express, pagas el transporte directamente al motorizado. El envío urgente con Dinsides es una modalidad distinta de Express. Si tienes dudas sobre la cobertura o el costo para tu dirección, escríbenos antes de comprar.",
        ],
        link: { href: SHIPPING_PATH, label: "Política de envíos" },
      },
      {
        id: "cuando-se-envia",
        question: "¿Cuándo se envía mi pedido?",
        answer: [
          "Para despachar, primero verificamos el pago completo que corresponda o el adelanto del delivery si elegiste contraentrega. Consulta el estado en la página de tu pedido. Si elegiste pagar al recoger, confirma la disponibilidad, el lugar y el horario antes de acudir.",
        ],
      },
      {
        id: "seguimiento",
        question: "¿Cómo sigo mi pedido?",
        answer: [
          "Cada pedido tiene un número y una página con su estado: pago en verificación, preparación y envío. Con cuenta lo encuentras en Mis pedidos.",
        ],
      },
      {
        id: "cambiar-pedido",
        question: "¿Puedo modificar o cancelar un pedido?",
        answer: [
          "Escríbenos lo antes posible con el número del pedido. Mientras no se haya preparado, es más sencillo ajustarlo.",
        ],
      },
    ],
  },
  {
    id: "devoluciones",
    title: "Devoluciones",
    items: [
      {
        id: "solicitar-devolucion",
        question: "¿Cómo solicito un cambio o una devolución?",
        answer: [
          "Escríbenos por el formulario de Contacto o el WhatsApp oficial con el comprobante o número de pedido y el motivo. Revisamos el caso y, si procede una devolución, coordinamos el envío mediante courier.",
        ],
        link: { href: RETURNS_PATH, label: "Política de Cambios y Devoluciones" },
      },
      {
        id: "producto-defectuoso",
        question: "¿Qué hago si mi producto llegó dañado o no funciona?",
        answer: [
          "Envíanos el comprobante o número de pedido y describe el problema. Si tienes fotos o un video, pueden ayudar a evaluarlo. Si detectaste la falla al recibir el producto, te recomendamos avisar en los primeros 7 días calendario. Esta recomendación deja intactos tus derechos y las garantías aplicables.",
        ],
        link: { href: RETURNS_PATH, label: "Plazos y garantías en la política de devoluciones" },
      },
      {
        id: "comprobante-rechazado",
        question: "¿Qué pasa si hay un problema con mi comprobante?",
        answer: [
          "Si no podemos verificarlo (por ejemplo, el monto no coincide o la imagen no se lee), te lo indicaremos para que envíes uno nuevo.",
        ],
      },
    ],
  },
  {
    id: "soporte",
    title: "Soporte",
    items: [
      {
        id: "contacto",
        question: "¿Cómo contacto al equipo?",
        answer: [
          "Con el formulario de esta página o desde la página de Contacto. Si tu consulta es sobre un pedido, incluye su número.",
        ],
      },
      {
        id: "elegir-producto",
        question: "¿Me ayudan a elegir un producto?",
        answer: [
          "Sí. Cuéntanos qué juegas, el tamaño de tu mano y tu forma de agarre, y te recomendamos opciones del catálogo.",
        ],
      },
      {
        id: "stock",
        question: "¿Cómo sé si un producto está disponible?",
        answer: [
          "La página de cada producto indica si puedes añadirlo al carrito. Para consultas de reposición, escríbenos.",
        ],
      },
      {
        id: "datos-personales",
        question: "¿Cómo actualizo o elimino mis datos?",
        answer: [
          "Puedes editar tus datos en Mi cuenta → Datos personales. Para solicitar el acceso, la rectificación o la eliminación de tu información, revisa nuestra Política de privacidad.",
        ],
      },
    ],
  },
];
