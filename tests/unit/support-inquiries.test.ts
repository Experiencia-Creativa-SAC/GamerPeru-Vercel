import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  submitContactInquiryAction,
  submitDistributorInquiryAction,
} from "@/lib/support/inquiry-actions";
import { buildInquiryEmail } from "@/lib/support/inquiry-email";
import { INQUIRY_NOTICE_VERSION } from "@/lib/support/inquiry-schema";
const receive = vi.hoisted(() => vi.fn());
vi.mock("@/lib/support/receipt", () => ({ receive }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
function form(extra: Record<string, string> = {}) {
  const f = new FormData();
  for (const [k, v] of Object.entries({
    source: "contacto",
    privacyNotice: INQUIRY_NOTICE_VERSION,
    requestKey: crypto.randomUUID(),
    topic: "Otro tema",
    name: "Prueba QA",
    email: "qa@example.invalid",
    message: "Consulta sintética de prueba",
    startedAt: String(Date.now()),
    ...extra,
  }))
    f.set(k, v);
  return f;
}
const idle = { status: "idle" } as const;
beforeEach(() => {
  receive.mockReset().mockResolvedValue("GP-2027-000001");
});
describe("recepción de soporte", () => {
  it.each(["contacto", "tienda-oficial", "preguntas-frecuentes"])(
    "confirma %s después de persistir incluso con autocompletado",
    async (source) => {
      const result = await submitContactInquiryAction(idle, form({ source }));
      expect(result).toEqual({ status: "success", reference: "GP-2027-000001" });
      expect(receive.mock.calls[0]?.[0]).toBe(source);
    }
  );
  it("registra distribuidores", async () => {
    expect(
      (
        await submitDistributorInquiryAction(
          idle,
          form({
            company: "Empresa QA",
            city: "Lima",
            phone: "999999999",
            businessType: "Tienda online",
          })
        )
      ).status
    ).toBe("success");
  });
  it.each([
    { privacyNotice: "" },
    { privacyNotice: "anterior" },
    { website: "trampa" },
    { email: "inválido" },
    { requestKey: "inválida" },
    { source: "desconocido" },
  ])("rechaza entradas inválidas", async (fields) => {
    expect(
      (await submitContactInquiryAction(idle, form(fields as unknown as Record<string, string>)))
        .status
    ).toBe("error");
    expect(receive).not.toHaveBeenCalled();
  });
  it("conserva la alternativa si falla la transacción", async () => {
    receive.mockRejectedValue(new Error());
    expect(await submitContactInquiryAction(idle, form())).toMatchObject({
      status: "error",
      message: expect.stringContaining("WhatsApp"),
    });
  });
  it.each(["reply", "ack"] as const)(
    "incluye referencia, firma e identidad en el correo %s",
    (kind) => {
      const mail = buildInquiryEmail("GP-2026-000001", kind, "Primera línea\n<script>");
      expect(mail.html).toContain("Primera línea<br>&lt;script&gt;");
      expect(mail.html).not.toContain("<script>");
      for (const part of [mail.html, mail.text]) {
        for (const expected of [
          "GP-2026-000001",
          "Equipo de atención de GamerPerú",
          "20602218725",
          "https://gamerperu.com",
        ])
          expect(part).toContain(expected);
      }
      expect(mail.subject).toContain("GP-2026-000001");
    }
  );
});
