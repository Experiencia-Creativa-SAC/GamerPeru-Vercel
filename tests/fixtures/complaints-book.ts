import type { ComplaintOriginal, ComplaintProvider } from "@/lib/complaints/contract";

export const fixtureProvider: ComplaintProvider = {
  name: "Proveedor de prueba",
  ruc: "20000000001",
  address: "Domicilio ficticio",
  email: "proveedor@example.test",
  contingency: "Test aislado",
};

export function originalFixture(marker = "01"): ComplaintOriginal {
  return {
    kind: "reclamo",
    minor: false,
    representative: null,
    consumer: {
      name: "Consumidor sintético " + marker,
      documentType: "CE",
      documentNumber: "QA-" + marker,
      address: "Domicilio sintético",
      phone: "",
      email: "fixture@example.test",
    },
    subjectType: "producto",
    subject: "Artículo de prueba",
    amount: "10.50",
    detail: "Detalle sintético para validar la hoja " + marker,
    request: "Respuesta de prueba",
    signature: "Consumidor de prueba",
    channel: "correo",
    sendCopy: true,
  };
}
