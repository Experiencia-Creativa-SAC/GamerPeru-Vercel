/**
 * Official-store and warranty copy. It describes how the store evaluates a case, not legal terms:
 * no coverage periods are stated here because none are defined yet, and every case is reviewed
 * under the Código de Protección y Defensa del Consumidor (see faq.ts, content boundary).
 */

export interface OfficialStorePoint {
  title: string;
  text: string;
}

export const OFFICIAL_STORE_BENEFITS: OfficialStorePoint[] = [
  {
    title: "Productos originales",
    text: "Vendemos periféricos de las marcas de nuestro catálogo, nunca réplicas ni copias.",
  },
  {
    title: "Unidades selladas y revisadas",
    text: "Cada pedido sale en su empaque original sellado, después de un control de calidad de nuestro equipo.",
  },
  {
    title: "Compra segura en gamerperu.com",
    text: "El checkout muestra Yape, Plin, transferencia bancaria y, según la entrega, contraentrega o pago al recoger. Nuestro equipo verifica los pagos por adelantado.",
  },
  {
    title: "Atención directa",
    text: "Te responde una persona del equipo, antes y después de la compra.",
  },
];

export const OFFICIAL_CHANNEL_CHECKS: OfficialStorePoint[] = [
  {
    title: "Compra en nuestro dominio",
    text: "Nuestra tienda en línea está en gamerperu.com. Desconfía de páginas o perfiles que usen nuestro nombre en otro dominio.",
  },
  {
    title: "Consulta las instrucciones de tu pedido",
    text: "Para pagos por adelantado, consulta la página de tu pedido y usa solo el WhatsApp oficial para coordinar. Si recibes instrucciones por otro canal, verifícalas con Gamer Perú antes de pagar.",
  },
  {
    title: "Escríbenos por los canales oficiales",
    text: "Usa el WhatsApp comercial o el formulario de esta página para recibir atención. El grupo de WhatsApp es comunitario. Si recibes una oferta por otro medio, consúltanos antes de pagar.",
  },
  {
    title: "Cuidado con los revendedores no verificados",
    text: "Un precio muy por debajo del mercado o la falta de comprobante son señales de alerta: el producto puede ser una réplica o no tener respaldo.",
  },
];

export const WARRANTY_EVALUATED: string[] = [
  "Fallas de la placa (PCB) o de la conexión que impiden usar el periférico.",
  "Sensor que salta, pierde el rastreo o no responde en una superficie adecuada.",
  "Switches con doble clic, teclas que no registran o que se activan solas.",
  "Receptor o dongle de origen que no se empareja o pierde la conexión.",
  "Batería que no carga con el cable original.",
];

export const WARRANTY_CAUSES_TO_REVIEW: string[] = [
  "Golpes, caídas o daños físicos.",
  "Contacto con líquidos o humedad.",
  "Apertura del cuerpo del periférico, modificaciones o reparaciones por cuenta propia.",
  "Interrumpir una actualización de firmware (desconectar el cable, batería agotada o apagar el PC).",
  "Desgaste normal por uso, como skates o superficies de mousepad.",
];

export const WARRANTY_STEPS: OfficialStorePoint[] = [
  {
    title: "Escríbenos",
    text: "Indica el comprobante o número de tu pedido y describe el problema.",
  },
  {
    title: "Comparte lo que observaste",
    text: "Si tienes fotos o un video corto del fallo, puedes compartirlos para facilitar la revisión.",
  },
  {
    title: "Revisamos el caso contigo",
    text: "Te indicamos los pasos y coordinamos el envío si necesitamos recibir el producto para evaluarlo.",
  },
];
