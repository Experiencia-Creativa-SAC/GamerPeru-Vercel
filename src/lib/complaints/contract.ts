import { z } from "zod";

export const civilDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(value + "T00:00:00Z");
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  });
const text = (max: number) => z.string().trim().min(1).max(max);
const document = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9-]{4,20}$/);
const optionalText = (max: number) => z.string().trim().max(max);
const documentType = z.enum(["DNI", "CE", "Pasaporte", "Otro"]);
const identity = z.object({ documentType, documentNumber: document });
const person = identity.extend({
  name: text(150),
  address: optionalText(400),
  phone: optionalText(32).refine((value) => !value || /^[+0-9 ()-]{6,32}$/.test(value)),
  email: z.union([z.literal(""), z.string().trim().email().max(254)]),
});
const signature = text(150);
export const originalSchema = z
  .object({
    kind: z.enum(["reclamo", "queja"]),
    minor: z.boolean(),
    consumer: person,
    representative: person.nullable(),
    subjectType: z.enum(["producto", "servicio"]),
    subject: text(1000),
    amount: optionalText(14).refine((value) => !value || /^\d{1,9}(?:[.,]\d{1,2})?$/.test(value)),
    detail: text(4000),
    request: text(2000),
    channel: z.enum(["correo", "domicilio"]),
    signature,
    sendCopy: z.boolean(),
  })
  .superRefine((values, ctx) => {
    const error = (path: string[], message: string) =>
      ctx.addIssue({ code: "custom", path, message });
    if (values.minor && !values.representative)
      error(["representative", "name"], "Indica quién representa al menor.");
    for (const [field, identity] of [
      ["consumer", values.consumer],
      ["representative", values.representative],
    ] as const) {
      if (identity?.documentType === "DNI" && !/^[0-9]{8}$/.test(identity.documentNumber))
        error([field, "documentNumber"], "El DNI tiene 8 dígitos.");
    }
    const contact = values.representative ?? values.consumer;
    if ((values.channel === "correo" || values.sendCopy) && !contact.email)
      error(
        [values.representative ? "representative" : "consumer", "email"],
        "Indica un correo para el envío."
      );
    if (values.channel === "domicilio" && !contact.address)
      error(
        [values.representative ? "representative" : "consumer", "address"],
        "Indica el domicilio para la respuesta."
      );
  });

export const intakeSchema = z.object({
  requestKey: z.string().uuid(),
  website: z.string().max(0),
  original: originalSchema,
});

export const providerSchema = z.object({
  name: text(150),
  ruc: z.string().regex(/^[0-9]{11}$/),
  address: text(350),
  email: z.string().email().max(254),
  contingency: optionalText(600),
});

export const complaintMailLabels = {
  constancia: "Constancia",
  respuesta: "Respuesta",
  aviso_nueva: "Aviso de ingreso",
  aviso_vencimiento: "Aviso de vencimiento",
};
export type ComplaintMailKind = keyof typeof complaintMailLabels;

export type ComplaintOriginal = z.infer<typeof originalSchema>;
export type ComplaintProvider = z.infer<typeof providerSchema>;
export type Receipt = {
  folio: string;
  registeredAt: string;
  dueOn: string;
  original: ComplaintOriginal;
  provider: ComplaintProvider;
};
export const caseStates = ["recibida", "en_atencion", "respondida"] as const;
export const caseStateLabels = {
  recibida: "Recibida",
  en_atencion: "En atención",
  respondida: "Respondida",
};
export const caseActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("gestion"),
    state: z.enum(["recibida", "en_atencion"]),
    assignee: z.string().uuid().nullable(),
  }),
  z.object({ action: z.literal("observacion"), note: text(3500) }),
  z.object({ action: z.literal("respuesta"), text: text(6000), signature, sendEmail: z.boolean() }),
  z.object({ action: z.literal("entrega"), date: civilDate, evidence: text(1500) }),
]);
export type CaseAction = z.infer<typeof caseActionSchema>;
