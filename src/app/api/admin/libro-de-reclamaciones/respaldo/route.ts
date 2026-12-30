import { authorizeBook, bookJson } from "@/lib/complaints/admin-http";
import { complaintsProvider } from "@/lib/complaints/config";
import { civilDate, intakeSchema } from "@/lib/complaints/contract";
import { originalFromForm } from "@/lib/complaints/form-data";
import { boundedText } from "@/lib/complaints/http";
import { registerComplaint } from "@/lib/complaints/intake";

export async function POST(request: Request) {
  return authorizeBook(request, "complaints:manage", async (actor) => {
    if (!request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded"))
      return bookJson({ message: "Formato inválido." }, 415);
    const body = await boundedText(request);
    if (body === null) return bookJson({ message: "La hoja es demasiado extensa." }, 413);
    const form = new URLSearchParams(body);
    const backupFolio = (form.get("backupFolio") ?? "").trim();
    const backupDate = form.get("backupDate") ?? "";
    const match = backupDate.match(/^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d$/);
    const receivedAt = new Date(backupDate + ":00-05:00");
    if (
      !match ||
      !civilDate.safeParse(match[1]).success ||
      !Number.isFinite(receivedAt.getTime()) ||
      receivedAt > new Date() ||
      !/^[A-Za-z0-9/-]{1,70}$/.test(backupFolio)
    )
      return bookJson({ message: "Indica el número y la fecha de la hoja original." }, 400);
    const parsed = intakeSchema.safeParse({
      requestKey: form.get("requestKey"),
      website: form.get("website"),
      original: originalFromForm(form),
    });
    if (!parsed.success)
      return bookJson(
        {
          message: "Revisa los datos originales.",
          fields: parsed.error.issues.map((x) => x.path.join(".")),
        },
        400
      );
    const contact = parsed.data.original.representative ?? parsed.data.original.consumer;
    if (
      parsed.data.original.sendCopy &&
      contact.email.toLowerCase() !== form.get("emailConfirmation")?.trim().toLowerCase()
    )
      return bookJson({ message: "Confirma el correo de destino." }, 400);
    const result = await registerComplaint({
      original: parsed.data.original,
      requestKey: parsed.data.requestKey,
      clientAddress: "backup",
      provider: complaintsProvider(),
      receivedAt,
      backup: { folio: backupFolio, actorId: actor },
    });
    return result.status === "registered"
      ? bookJson({ receipt: result.receipt }, 201)
      : bookJson({ message: "Esta hoja de respaldo ya fue registrada o el intento cambió." }, 409);
  });
}
