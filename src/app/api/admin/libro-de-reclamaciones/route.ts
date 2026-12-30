import { z } from "zod";
import { authorizeBook, bookJson } from "@/lib/complaints/admin-http";
import {
  changeComplaint,
  complaintAssignees,
  complaintExport,
  complaintList,
  readComplaint,
} from "@/lib/complaints/admin-service";
import { caseActionSchema, caseStates, civilDate } from "@/lib/complaints/contract";
import { boundedText, privateBookHeaders } from "@/lib/complaints/http";

const requestSchema = z.discriminatedUnion("operation", [
  z.object({
    operation: z.literal("list"),
    folio: z.string().regex(/^(?:\d{1,9}|\d{4}-\d{1,9})?$/),
    state: z.union([z.enum(caseStates), z.literal("")]),
    page: z.number().int().min(1).max(1000),
  }),
  z.object({ operation: z.literal("read"), id: z.string().uuid() }),
  z.object({
    operation: z.literal("write"),
    id: z.string().uuid(),
    revision: z.number().int().nonnegative(),
    operationId: z.string().uuid(),
    change: caseActionSchema,
  }),
  z.object({ operation: z.literal("export"), from: civilDate, to: civilDate }),
]);
const messages: Record<string, string> = {
  missing: "La reclamación no está disponible.",
  closed: "La respuesta ya fue comunicada.",
  assignee: "El responsable ya no tiene permiso para gestionar reclamaciones.",
  stale: "El expediente cambió. Vuelve a abrirlo antes de guardar.",
  response_exists: "Ya hay una respuesta asentada.",
  channel: "El correo electrónico no es el canal elegido por el consumidor.",
  invalid_delivery:
    "Revisa que exista una respuesta, que el envío no esté en curso y que la fecha sea válida.",
};

export async function POST(request: Request) {
  return authorizeBook(request, "complaints:manage", async (actor) => {
    if (!request.headers.get("content-type")?.startsWith("application/json"))
      return bookJson({ message: "Formato inválido." }, 415);
    const body = await boundedText(request);
    if (body === null) return bookJson({ message: "La solicitud es demasiado extensa." }, 413);
    const parsed = requestSchema.safeParse(JSON.parse(body));
    if (!parsed.success) return bookJson({ message: "Revisa los datos de la operación." }, 400);
    const input = parsed.data;
    if (input.operation === "list") return bookJson(await complaintList(input));
    if (input.operation === "read") {
      const [complaint, assignees] = await Promise.all([
        readComplaint(input.id),
        complaintAssignees(),
      ]);
      return complaint
        ? bookJson({ complaint, assignees })
        : bookJson({ message: messages.missing }, 404);
    }
    if (input.operation === "write") {
      const result = await changeComplaint(
        input.id,
        input.revision,
        input.operationId,
        actor,
        input.change
      );
      return result === "saved"
        ? bookJson({ saved: true })
        : bookJson({ message: messages[result] }, 409);
    }
    return authorizeBook(request, "complaints:export", async (exportActor) => {
      if (input.from > input.to)
        return bookJson({ message: "El intervalo de fechas es inválido." }, 400);
      const records = await complaintExport(input.from, input.to, exportActor);
      if (!records)
        return bookJson(
          { message: "El intervalo supera 500 hojas. Selecciona fechas más acotadas." },
          422
        );
      return new Response(
        JSON.stringify({ generatedAt: new Date().toISOString(), ...input, records }, null, 2),
        {
          headers: {
            ...privateBookHeaders,
            "Content-Type": "application/json; charset=utf-8",
            "Content-Disposition": 'attachment; filename="libro-de-reclamaciones.json"',
          },
        }
      );
    });
  });
}
