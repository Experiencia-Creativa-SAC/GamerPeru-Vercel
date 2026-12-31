"use server";

import { headers } from "next/headers";
import { z } from "zod";
import {
  contactInquirySchema,
  distributorInquirySchema,
  type InquiryFormState,
} from "./inquiry-schema";
import { receive } from "./receipt";

async function submit(kind: "contact" | "distributor", form: FormData): Promise<InquiryFormState> {
  const values = Object.fromEntries(form);
  const key = z.string().uuid().safeParse(values.requestKey);
  const source = kind === "distributor" ? "distribuidores" : values.source;
  if (
    values.website ||
    !key.success ||
    typeof source !== "string" ||
    !(
      kind === "distributor" ||
      ["contacto", "tienda-oficial", "preguntas-frecuentes"].includes(source)
    )
  )
    return {
      status: "error",
      message: "No pudimos registrar la consulta. Revisa el formulario o contáctanos por WhatsApp.",
    };
  const parsed = (kind === "contact" ? contactInquirySchema : distributorInquirySchema).safeParse(
    values
  );
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] ??= issue.message;
    return { status: "error", message: "Revisa los campos marcados.", fieldErrors };
  }
  try {
    const ip = (await headers()).get("cf-connecting-ip") ?? "unknown";
    return { status: "success", reference: await receive(source, key.data, parsed.data, ip) };
  } catch {
    return {
      status: "error",
      message: "No pudimos registrar tu consulta. Reintenta o escríbenos por WhatsApp.",
    };
  }
}
export async function submitContactInquiryAction(_previous: InquiryFormState, form: FormData) {
  return submit("contact", form);
}
export async function submitDistributorInquiryAction(_previous: InquiryFormState, form: FormData) {
  return submit("distributor", form);
}
