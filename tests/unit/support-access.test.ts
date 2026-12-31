import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addNote,
  manageInquiry,
  notificationSettings,
  queueReply,
  retryJob,
  searchInbox,
  testTelegram,
} from "@/lib/support/admin";
import { supportStaff } from "@/lib/support/staff";
import { sentryBeforeSend } from "@/lib/observability/sentry-sanitize";

const { guard, execute, transaction } = vi.hoisted(() => ({
  guard: vi.fn(),
  execute: vi.fn(),
  transaction: vi.fn(),
}));
vi.mock("@/lib/auth/rbac", () => ({ requirePermission: guard }));
vi.mock("@/lib/support/database", () => ({ supportDb: { execute, transaction } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
describe("permisos del centro de atención", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    guard.mockRejectedValue(new Error("forbidden"));
  });
  it("comprueba permisos antes de leer o escribir", async () => {
    const form = new FormData(),
      id = crypto.randomUUID();
    for (const action of [
      () => searchInbox(form),
      supportStaff,
      () => addNote(id, form),
      () => manageInquiry(id, form),
      () => queueReply(id, form),
      () => retryJob(id),
      () => notificationSettings(form),
      testTelegram,
    ]) {
      await expect(action()).rejects.toThrow("forbidden");
      expect(guard).toHaveBeenLastCalledWith("support:manage");
    }
    expect(execute).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });
  it("un operador de soporte necesita además gestión de personal para configurar o probar", async () => {
    guard.mockImplementation(async (p: string) => {
      if (p === "staff:manage") throw Error("forbidden");
      return { authUserId: crypto.randomUUID() };
    });
    for (const action of [() => notificationSettings(new FormData()), testTelegram]) {
      await expect(action()).rejects.toThrow("forbidden");
      expect(guard).toHaveBeenLastCalledWith("staff:manage");
    }
    expect(execute).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });
  it.each(["/soporte/contacto", "/admin/consultas", "/api/support/resend", "/api/inngest"])(
    "descarta el cuerpo privado de %s en Sentry",
    (url) => {
      expect(
        sentryBeforeSend({
          type: undefined,
          request: { url, data: { note: "marcador privado de ensayo" } },
        })
      ).toBeNull();
    }
  );
});
