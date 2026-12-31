export const sources = [
  "contacto",
  "distribuidores",
  "tienda-oficial",
  "preguntas-frecuentes",
] as const;
export const states = [
  "Nueva",
  "En atención",
  "Respondida",
  "Resuelta",
  "Archivada",
  "Spam",
] as const;
export const priorities = ["Baja", "Normal", "Alta", "Urgente"] as const;
export function lima(value: string) {
  return new Intl.DateTimeFormat("es-PE", {
    timeZone: "America/Lima",
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
}
