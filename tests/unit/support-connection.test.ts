import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";

const { cloud, connect, orm, execute } = vi.hoisted(() => ({
  cloud: vi.fn(),
  connect: vi.fn(),
  orm: vi.fn(),
  execute: vi.fn(),
}));
vi.mock("@opennextjs/cloudflare", () => ({ getCloudflareContext: cloud }));
vi.mock("postgres", () => ({ default: connect }));
vi.mock("drizzle-orm/postgres-js", () => ({ drizzle: orm }));

describe("conexión exclusiva de soporte", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.resetAllMocks();
    vi.stubEnv("DATABASE_URL", "postgres://store.invalid/store");
    vi.stubEnv("SUPPORT_DATABASE_URL", "");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  it("en Node falta la conexión dedicada aunque exista DATABASE_URL", async () => {
    const { supportDb } = await import("@/lib/support/database");
    await expect(supportDb.execute(sql`select 1`)).rejects.toThrow("SUPPORT_DATABASE_UNAVAILABLE");
    expect(connect).not.toHaveBeenCalled();
  });
  it("Workers exige su propio binding, incluso con las dos URL en el entorno", async () => {
    vi.stubGlobal("navigator", { userAgent: "Cloudflare-Workers" });
    vi.stubEnv("SUPPORT_DATABASE_URL", "postgres://local.invalid/support");
    cloud.mockReturnValue({
      ctx: {},
      env: { HYPERDRIVE: { connectionString: "postgres://store.invalid/store" } },
    });
    const { supportDb } = await import("@/lib/support/database");
    await expect(supportDb.execute(sql`select 1`)).rejects.toThrow("SUPPORT_DATABASE_UNAVAILABLE");
    expect(connect).not.toHaveBeenCalled();
  });
  it.each(["identidad inesperada", "conexión caída"])(
    "bloquea la operación ante %s, sin reconectar con la tienda",
    async (failure) => {
      vi.stubGlobal("navigator", { userAgent: "Cloudflare-Workers" });
      cloud.mockReturnValue({
        ctx: {},
        env: {
          HYPERDRIVE: { connectionString: "postgres://store.invalid" },
          SUPPORT_HYPERDRIVE: { connectionString: "postgres://support.invalid" },
        },
      });
      if (failure === "conexión caída") execute.mockRejectedValue(new Error("offline"));
      else execute.mockResolvedValue([{ permitted: false }]);
      orm.mockReturnValue({ transaction: (fn: (tx: unknown) => unknown) => fn({ execute }) });
      const { supportDb } = await import("@/lib/support/database");
      const work = vi.fn();
      await expect(supportDb.transaction(work)).rejects.toThrow(
        failure === "conexión caída" ? "offline" : "SUPPORT_DATABASE_IDENTITY"
      );
      expect(work).not.toHaveBeenCalled();
      expect(connect).toHaveBeenCalledTimes(1);
      expect(connect.mock.calls[0]?.[0]).toBe("postgres://support.invalid");
    }
  );
});
