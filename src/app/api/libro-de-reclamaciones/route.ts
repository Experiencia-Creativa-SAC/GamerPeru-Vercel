import { complaintsAvailable, complaintsProvider } from "@/lib/complaints/config";
import { intakeSchema } from "@/lib/complaints/contract";
import { originalFromForm } from "@/lib/complaints/form-data";
import { bookRequestOrigin, boundedText, privateBookHeaders } from "@/lib/complaints/http";
import { registerComplaint } from "@/lib/complaints/intake";
import { bookHtml, receiptText } from "@/lib/complaints/receipt";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const wantsJson = request.headers.get("accept") === "application/json";
  const reply = (status: number, message: string, fields?: string[]) =>
    wantsJson
      ? Response.json({ message, fields }, { status, headers: privateBookHeaders })
      : new Response(bookHtml("Libro de Reclamaciones", message), {
          status,
          headers: {
            ...privateBookHeaders,
            "Content-Type": "text/html; charset=utf-8",
            "Content-Security-Policy":
              "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
          },
        });
  if (!bookRequestOrigin(request, !wantsJson))
    return reply(403, "Inicia la solicitud desde el Libro de Reclamaciones.");
  if (!request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded"))
    return reply(415, "Formato de formulario inválido.");
  if (!complaintsAvailable())
    return reply(
      503,
      "El registro virtual no está disponible. Consulta el canal de respaldo en el Libro."
    );
  try {
    const body = await boundedText(request);
    if (body === null) return reply(413, "La hoja es demasiado extensa.");
    const form = new URLSearchParams(body);
    const parsed = intakeSchema.safeParse({
      requestKey: form.get("requestKey"),
      website: form.get("website"),
      original: originalFromForm(form, true),
    });
    if (!parsed.success)
      return reply(
        400,
        "Revisa los datos de la hoja.",
        parsed.error.issues.map((issue) => issue.path.join("."))
      );
    const { original, requestKey } = parsed.data;
    const contact = original.representative ?? original.consumer;
    if (
      original.sendCopy &&
      contact.email.toLowerCase() !== form.get("emailConfirmation")?.trim().toLowerCase()
    )
      return reply(400, "Confirma el correo de destino.", ["emailConfirmation"]);
    const result = await registerComplaint({
      original,
      requestKey,
      provider: complaintsProvider(),
      clientAddress: request.headers.get("cf-connecting-ip") ?? "sin-direccion",
    });
    if (result.status === "limited")
      return reply(
        429,
        "Por ahora no podemos registrar otra hoja. Consulta el canal de respaldo o inténtalo más tarde."
      );
    if (result.status === "duplicate")
      return reply(
        409,
        "Ya se registró una hoja igual recientemente. Revisa tu constancia o contacta al equipo."
      );
    if (result.status !== "registered")
      return reply(
        409,
        "La hoja cambió después de un intento. Revisa si ya se registró antes de volver a enviarla."
      );
    if (wantsJson)
      return Response.json(
        { receipt: result.receipt },
        { status: 201, headers: privateBookHeaders }
      );
    return new Response(
      bookHtml("Constancia registrada · imprime esta página", receiptText(result.receipt)),
      {
        status: 201,
        headers: {
          ...privateBookHeaders,
          "Content-Type": "text/html; charset=utf-8",
          "Content-Security-Policy":
            "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
        },
      }
    );
  } catch {
    return reply(
      503,
      "No pudimos comprobar el registro. Reintenta desde la misma hoja o utiliza el canal de respaldo."
    );
  }
}
