import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/admin/support-pending/route";
import type * as Rbac from "@/lib/auth/rbac";
import {
  requireAdminAccess,
  AuthenticationRequiredError,
  type VerifiedAuthContextReady,
} from "@/lib/auth/rbac";
const execute = vi.hoisted(() => vi.fn());
vi.mock("@/lib/support/database", () => ({ supportDb: { execute } }));
vi.mock("@/lib/auth/rbac", async (original) => ({
  ...(await original<typeof Rbac>()),
  requireAdminAccess: vi.fn(),
}));
describe("contador privado de expedientes", () => {
  beforeEach(() => vi.resetAllMocks());
  it("impide contar sin sesión o sin support:manage", async () => {
    vi.mocked(requireAdminAccess)
      .mockRejectedValueOnce(new AuthenticationRequiredError())
      .mockResolvedValueOnce({
        permissions: new Set(["catalog:manage"]),
      } as VerifiedAuthContextReady);
    expect((await GET()).status).toBe(401);
    expect((await GET()).status).toBe(403);
    expect(execute).not.toHaveBeenCalled();
  });
  it("devuelve únicamente el total o un error privado", async () => {
    vi.mocked(requireAdminAccess).mockResolvedValue({
      permissions: new Set(["support:manage"]),
    } as VerifiedAuthContextReady);
    execute.mockResolvedValueOnce([{ count: 0 }]).mockRejectedValueOnce(new Error("offline"));
    const ok = await GET();
    expect(await ok.json()).toEqual({ count: 0 });
    expect(ok.headers.get("cache-control")).toContain("no-store");
    const failure = await GET();
    expect(failure.status).toBe(503);
    expect(await failure.json()).not.toHaveProperty("count");
  });
});
