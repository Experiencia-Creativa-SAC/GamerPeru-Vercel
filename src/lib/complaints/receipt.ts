import type { Receipt } from "./contract";

export const bookNotice =
  "El proveedor debe responder en un máximo de 15 días hábiles improrrogables. Presentar esta hoja no impide usar otras vías de solución ni es requisito previo para acudir al Indecopi.";
export const definitions = {
  reclamo: "Disconformidad con un producto o servicio.",
  queja: "Disconformidad con la atención al público o por un motivo ajeno al producto o servicio.",
};

export function receiptSections(receipt: Receipt) {
  const { provider, original, folio, registeredAt, dueOn } = receipt;
  const local = new Intl.DateTimeFormat("es-PE", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "America/Lima",
  }).format(new Date(registeredAt));
  const person = (p: Receipt["original"]["consumer"]): [string, string][] => [
    ["Nombre", p.name],
    ["Documento", p.documentType + " " + p.documentNumber],
    ["Domicilio", p.address || "—"],
    ["Teléfono", p.phone || "—"],
    ["Correo", p.email || "—"],
  ];
  const sections: { title: string; rows: [string, string][] }[] = [
    {
      title: "Hoja de Reclamación",
      rows: [
        ["Número", folio],
        ["Registro (hora del Perú)", local],
        ["Fecha límite de respuesta", dueOn],
        ["Proveedor", provider.name],
        ["RUC", provider.ruc],
        ["Domicilio", provider.address],
        ["Contacto", provider.email],
      ],
    },
    { title: "1. Identificación del consumidor", rows: person(original.consumer) },
    ...(original.representative
      ? [{ title: "Datos del representante", rows: person(original.representative) }]
      : []),
    {
      title: "2. Identificación del bien contratado",
      rows: [
        ["Tipo", original.subjectType === "producto" ? "Producto" : "Servicio"],
        ["Descripción", original.subject],
        ["Monto reclamado", original.amount ? "S/ " + original.amount : "No indicado"],
      ],
    },
    {
      title: "3. Detalle de la reclamación y pedido",
      rows: [
        ["Tipo", original.kind === "reclamo" ? "Reclamo" : "Queja"],
        ["Detalle", original.detail],
        ["Pedido", original.request],
        ["Canal de respuesta", original.channel === "correo" ? "Correo electrónico" : "Domicilio"],
        ["Firma declarada por el consumidor o representante", original.signature],
      ],
    },
    {
      title: "4. Observaciones y acciones del proveedor",
      rows: [
        ["Estado al registrar", "Pendiente de atención"],
        ["Fecha de comunicación de la respuesta", "Pendiente"],
        ["Firma del proveedor", "Pendiente"],
      ],
    },
  ];
  return sections;
}

export function receiptText(receipt: Receipt) {
  return (
    receiptSections(receipt)
      .map(
        ({ title, rows }) =>
          title + "\n" + rows.map(([label, value]) => label + ": " + value).join("\n")
      )
      .join("\n\n") +
    "\n\n" +
    bookNotice +
    "\n"
  );
}

export function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function bookHtml(heading: string, text: string) {
  return (
    '<!doctype html><html lang="es-PE"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>' +
    escapeHtml(heading) +
    "</title><main><h1>" +
    escapeHtml(heading) +
    '</h1><pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">' +
    escapeHtml(text) +
    '</pre><p><a href="/libro-de-reclamaciones">Volver al Libro de Reclamaciones</a></p></main></html>'
  );
}
