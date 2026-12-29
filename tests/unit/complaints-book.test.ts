import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { addPeruvianBusinessDays, peruDate, retentionDate } from "@/lib/complaints/calendar";
import { originalFromForm } from "@/lib/complaints/form-data";
import { originalSchema } from "@/lib/complaints/contract";
import { isComplaintsPath } from "@/lib/complaints/paths";
import { bookHtml, receiptText } from "@/lib/complaints/receipt";
import { verifyResendDelivery } from "@/lib/complaints/webhook";
import { sentryBeforeSend } from "@/lib/observability/sentry-sanitize";
import { fixtureProvider, originalFixture } from "../fixtures/complaints-book";

describe("Libro de Reclamaciones", () => {
  it("calcula el plazo desde el día siguiente y excluye feriados nacionales y Semana Santa", () => {
    expect(peruDate(new Date("2026-12-09T04:59:59Z"))).toBe("2026-12-08");
    expect(addPeruvianBusinessDays("2026-12-24", 15)).toBe("2027-01-18");
    expect(addPeruvianBusinessDays("2027-03-24", 1)).toBe("2027-03-29");
    expect(addPeruvianBusinessDays("2026-07-27", 1)).toBe("2026-07-30");
    expect(addPeruvianBusinessDays("2026-07-27", 1, new Set(["2026-07-30"]))).toBe("2026-07-31");
    expect(retentionDate("2028-02-29")).toBe("2030-03-01");
    expect(peruDate(new Date("2027-01-01T04:59:59Z"))).toBe("2026-12-31");
    expect(peruDate(new Date("2027-01-01T05:00:00Z"))).toBe("2027-01-01");
    expect(addPeruvianBusinessDays("2026-12-31", 15)).toBe("2027-01-22");
    expect(addPeruvianBusinessDays("2027-03-24", 15)).toBe("2027-04-16");
  });
  it("acepta queja con respuesta al domicilio y exige representante para un menor", () => {
    const original = originalFixture();
    expect(
      originalSchema.safeParse({
        ...original,
        kind: "queja",
        channel: "domicilio",
        sendCopy: false,
        consumer: { ...original.consumer, email: "" },
      }).success
    ).toBe(true);
    expect(originalSchema.safeParse({ ...original, minor: true }).success).toBe(false);
    expect(
      originalSchema.safeParse({ ...original, minor: true, representative: original.consumer })
        .success
    ).toBe(true);
    expect(
      originalSchema.safeParse({
        ...original,
        consumer: { ...original.consumer, documentType: "DNI", documentNumber: "QA-12345" },
      }).success
    ).toBe(false);
  });
  it("envía automáticamente la constancia virtual al correo declarado del consumidor o representante", () => {
    const fields = new URLSearchParams({ consumerEmail: "qa@example.test" });
    expect(originalFromForm(fields, true).sendCopy).toBe(true);
    expect(originalFromForm(fields).sendCopy).toBe(false);
    fields.set("representativeName", "Representante sintético");
    expect(originalFromForm(fields, true).sendCopy).toBe(false);
    fields.set("representativeEmail", "representante@example.test");
    expect(originalFromForm(fields, true).sendCopy).toBe(true);
  });
  it("la constancia incluye los apartados y escapa el contenido introducido por el consumidor", () => {
    const text = receiptText({
      provider: fixtureProvider,
      original: { ...originalFixture(), detail: "<script>alert(1)</script>" },
      folio: "2026-000001",
      registeredAt: "2026-12-24T12:00:00Z",
      dueOn: "2027-01-18",
    });
    expect(text).toContain("2026-000001");
    expect(text).toContain("Firma del proveedor");
    expect(text).toContain("improrrogables");
    expect(bookHtml("Constancia", text)).not.toContain("<script>");
    expect(bookHtml("Constancia", text)).toContain("&lt;script&gt;");
    expect(isComplaintsPath("https://gamerperu.com/libro-de-reclamaciones")).toBe(true);
    expect(isComplaintsPath("/api/admin/libro-de-reclamaciones/respaldo")).toBe(true);
    expect(isComplaintsPath("/legal/devoluciones")).toBe(false);
  });
  it("excluye de Sentry los datos sintéticos de hojas, trámites administrativos y webhooks", () => {
    for (const route of [
      "/libro-de-reclamaciones",
      "/api/admin/libro-de-reclamaciones",
      "/api/libro-de-reclamaciones/entrega",
    ]) {
      expect(
        sentryBeforeSend({
          type: undefined,
          request: {
            url: "https://gamerperu.com" + route,
            data: {
              email: "synthetic-secret@example.test",
              detail: "Información privada de ensayo",
            },
          },
        })
      ).toBeNull();
    }
  });
  it("verifica el webhook original y rechaza alteraciones y firmas antiguas", async () => {
    const body = '{"type":"email.delivered"}';
    const raw = Buffer.alloc(32, 5);
    const secret = "whsec_" + raw.toString("base64");
    const time = 1_800_000_000;
    const event = "msg_fixture123";
    const signature = createHmac("sha256", raw)
      .update(event + "." + time + "." + body)
      .digest("base64");
    const headers = new Headers({
      "svix-id": event,
      "svix-timestamp": String(time),
      "svix-signature": "v1," + signature,
    });
    expect(await verifyResendDelivery(body, headers, secret, time * 1000)).toBe(true);
    expect(await verifyResendDelivery(body + " ", headers, secret, time * 1000)).toBe(false);
    expect(await verifyResendDelivery(body, headers, secret, (time + 301) * 1000)).toBe(false);
  });
});
