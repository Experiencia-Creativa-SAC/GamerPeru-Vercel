import type { LegalDocument } from "./types";

export const RETURNS_PATH = "/legal/devoluciones";

export const RETURNS_POLICY: LegalDocument = {
  slug: "devoluciones",
  eyebrow: "Legal",
  title: "Política de Cambios y Devoluciones",
  summary:
    "Consulta cuándo puedes solicitar un cambio o una devolución en GamerPerú, cómo comunicar un problema y quién asume el transporte.",
  updatedAt: "2026-12-31",
  sections: [
    {
      id: "devoluciones-voluntarias",
      heading: "1. Devoluciones voluntarias",
      paragraphs: [
        "Cuando el producto recibido corresponde a lo comprado y funciona correctamente, no aceptamos devoluciones voluntarias por cambio de opinión o por preferencias personales de forma, tamaño, color o comodidad. Se respetan los supuestos de devolución previstos por la legislación aplicable.",
      ],
    },
    {
      id: "casos-que-atendemos",
      heading: "2. Casos que atendemos",
      items: [
        "Defectos de fabricación.",
        "Productos defectuosos.",
        "Productos distintos a los comprados.",
        "Otros supuestos previstos por la legislación aplicable.",
      ],
      paragraphs: [
        "Según el caso y los derechos legales del consumidor, corresponde la reparación, el reemplazo del producto o la devolución del dinero.",
        "Una falla de fabricación puede dar lugar a una revisión de garantía. Si la ficha indica una garantía específica, consulta sus condiciones para ese producto. Se mantienen los derechos que te reconoce la ley.",
        "Aceptamos productos abiertos o probados cuando abrirlos o probarlos sea necesario para detectar un defecto.",
        "No cobramos ningún cargo por reposición.",
        "Procesamos los reembolsos aprobados en un máximo de 3 días calendario desde su aprobación, sin perjuicio de los plazos legales aplicables.",
      ],
    },
    {
      id: "cuando-comunicar",
      heading: "3. Cuándo comunicar un defecto",
      paragraphs: [
        "El plazo comercial para solicitar una devolución por defecto es de 30 días calendario desde la recepción del producto, sin limitar los derechos legales del consumidor ni las garantías aplicables.",
        "Si detectas un defecto al recibir el producto, te recomendamos comunicarlo durante los primeros 7 días calendario desde la recepción. Este plazo es una recomendación y no limita ni extingue tus derechos como consumidor ni las garantías aplicables.",
      ],
    },
    {
      id: "transporte",
      heading: "4. Costos de transporte",
      paragraphs: [
        "Coordinamos las devoluciones mediante courier a través de nuestros canales oficiales de atención.",
        "GamerPerú asume los costos de transporte de una devolución procedente por un defecto confirmado o por un error atribuible a la tienda.",
      ],
    },
    {
      id: "solicitud",
      heading: "5. Cómo presentar una solicitud",
      paragraphs: [
        "Comunícate por los canales oficiales de atención de GamerPerú. Proporciona el comprobante o número de pedido y una descripción del problema.",
        "Puedes usar el formulario de Contacto o el WhatsApp oficial que figura en esa página. Si tienes fotos o un video de la falla, puedes compartirlos por WhatsApp para facilitar la revisión.",
        "Revisaremos el caso y te indicaremos la solución que corresponda. Si necesitamos recibir el producto para evaluarlo o procede una devolución, coordinaremos el envío contigo por el canal de atención.",
      ],
      links: [{ label: "Canales oficiales de atención", href: "/soporte/contacto" }],
    },
    {
      id: "derechos-del-consumidor",
      heading: "6. Derechos del consumidor",
      paragraphs: [
        "Esta política se aplica conforme al Código de Protección y Defensa del Consumidor del Perú, Ley N.º 29571, y respeta los derechos reconocidos por la legislación aplicable.",
      ],
      links: [
        {
          label: "Consultar la Ley N.º 29571",
          href: "https://diariooficial.elperuano.pe/Normas/obtenerDocumento?idNorma=17",
        },
      ],
    },
  ],
};
