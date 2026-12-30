import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  CANONICAL_ROLES,
  CANONICAL_PERMISSIONS,
  AuthenticationRequiredError,
  ForbiddenError,
  AuthorizationUnavailableError,
} from "@/lib/auth/rbac";
import type { PermissionName } from "@/lib/auth/rbac";
import { logger } from "@/lib/logger";

// Hoisted mock state
const mockState = {
  verifiedIdentity: {
    success: true,
    identity: {
      authUserId: "018f0000-0000-7000-8000-000000000001",
      email: "staff@gamerperu.com",
      role: "authenticated",
      aal: "aal1",
      amr: ["password"],
      sessionExpiresAt: 9999999999,
      issuedAt: 1000000000,
    },
  } as
    | { success: true; identity: { authUserId: string; email: string; [key: string]: unknown } }
    | { success: false; error?: { code: string; message: string } },
  dbRows: [] as Array<{ roleName: string; permissionName: string | null }>,
  shouldDbThrow: false,
  thrownDbError: new Error("PostgreSQL connection timeout"),
};

vi.mock("@/lib/auth/claims", () => ({
  getVerifiedIdentity: vi.fn(async () => mockState.verifiedIdentity),
}));

vi.mock("@/db", () => ({
  db: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        innerJoin: vi.fn(() => ({
          leftJoin: vi.fn(() => ({
            leftJoin: vi.fn(() => ({
              where: vi.fn(async () => {
                if (mockState.shouldDbThrow) {
                  throw mockState.thrownDbError;
                }
                return mockState.dbRows;
              }),
            })),
          })),
        })),
      })),
    })),
  },
}));

describe("GP-015 AUTH8-BR1 — RBAC Server Authorization Runtime Tests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.verifiedIdentity = {
      success: true,
      identity: {
        authUserId: "018f0000-0000-7000-8000-000000000001",
        email: "staff@gamerperu.com",
        role: "authenticated",
        aal: "aal1",
        amr: ["password"],
        sessionExpiresAt: 9999999999,
        issuedAt: 1000000000,
      },
    };
    mockState.dbRows = [];
    mockState.shouldDbThrow = false;
    mockState.thrownDbError = new Error("PostgreSQL connection timeout");
  });

  it("proves CANONICAL_ROLES and CANONICAL_PERMISSIONS constants are complete", () => {
    expect(CANONICAL_ROLES.length).toBe(5);
    expect(CANONICAL_PERMISSIONS).toHaveLength(15);
    expect(CANONICAL_PERMISSIONS).toEqual(
      expect.arrayContaining([
        "blog:edit",
        "blog:publish",
        "complaints:manage",
        "complaints:export",
      ])
    );
  });

  it("A: returns UNAUTHENTICATED context when user is not authenticated", async () => {
    const { getVerifiedAuthContext, hasPermission, requirePermission } =
      await import("@/lib/auth/rbac");

    mockState.verifiedIdentity = {
      success: false,
      error: { code: "NO_SESSION", message: "None" },
    };

    const context = await getVerifiedAuthContext();
    expect(context.status).toBe("UNAUTHENTICATED");
    expect(context.authUserId).toBeNull();
    expect(context.roles).toEqual([]);
    expect(context.permissions.size).toBe(0);

    const permitted = await hasPermission("catalog:manage");
    expect(permitted).toBe(false);

    await expect(requirePermission("catalog:manage")).rejects.toThrow(AuthenticationRequiredError);
  });

  it("B: returns empty roles and permissions for authenticated user with zero user_roles", async () => {
    const { getVerifiedAuthContext, hasPermission, requirePermission } =
      await import("@/lib/auth/rbac");

    mockState.dbRows = []; // No user_roles in database

    const context = await getVerifiedAuthContext();
    expect(context.status).toBe("READY");
    if (context.status === "READY") {
      expect(context.authUserId).toBe("018f0000-0000-7000-8000-000000000001");
      expect(context.roles).toEqual([]);
      expect(context.permissions.size).toBe(0);
    }

    const permitted = await hasPermission("catalog:manage");
    expect(permitted).toBe(false);

    await expect(requirePermission("catalog:manage")).rejects.toThrow(ForbiddenError);
  });

  it("C: grants exactly 3 permissions for ADMIN_CATALOG and denies the other 7", async () => {
    const { getVerifiedAuthContext, hasPermission, requirePermission } =
      await import("@/lib/auth/rbac");

    mockState.dbRows = [
      { roleName: "ADMIN_CATALOG", permissionName: "catalog:manage" },
      { roleName: "ADMIN_CATALOG", permissionName: "catalog:publish" },
      { roleName: "ADMIN_CATALOG", permissionName: "catalog:ai_research" },
    ];

    const context = await getVerifiedAuthContext();
    expect(context.status).toBe("READY");
    if (context.status === "READY") {
      expect(context.roles).toEqual(["ADMIN_CATALOG"]);
      expect(context.permissions.size).toBe(3);
      expect(context.permissions.has("catalog:manage")).toBe(true);
      expect(context.permissions.has("catalog:publish")).toBe(true);
      expect(context.permissions.has("catalog:ai_research")).toBe(true);
    }

    // Allowed
    expect(await hasPermission("catalog:manage")).toBe(true);
    expect(await hasPermission("catalog:publish")).toBe(true);
    expect(await hasPermission("catalog:ai_research")).toBe(true);
    await expect(requirePermission("catalog:manage")).resolves.toBeDefined();

    // Denied (Negative Matrix for ADMIN_CATALOG)
    const deniedPerms = [
      "orders:manage",
      "orders:verify",
      "staff:manage",
      "ai:manage_credentials",
      "audit:export",
      "support:manage",
      "support:review_rma",
    ] as const;

    for (const perm of deniedPerms) {
      expect(await hasPermission(perm)).toBe(false);
      await expect(requirePermission(perm)).rejects.toThrow(ForbiddenError);
    }
  });

  it("D: grants exactly 2 permissions for ADMIN_ORDERS and denies the other 8", async () => {
    const { getVerifiedAuthContext, hasPermission } = await import("@/lib/auth/rbac");

    mockState.dbRows = [
      { roleName: "ADMIN_ORDERS", permissionName: "orders:manage" },
      { roleName: "ADMIN_ORDERS", permissionName: "orders:verify" },
    ];

    const context = await getVerifiedAuthContext();
    expect(context.status).toBe("READY");
    if (context.status === "READY") {
      expect(context.roles).toEqual(["ADMIN_ORDERS"]);
      expect(context.permissions.size).toBe(2);
      expect(context.permissions.has("orders:manage")).toBe(true);
      expect(context.permissions.has("orders:verify")).toBe(true);
    }

    expect(await hasPermission("orders:manage")).toBe(true);
    expect(await hasPermission("orders:verify")).toBe(true);

    // Negative security check
    expect(await hasPermission("catalog:manage")).toBe(false);
    expect(await hasPermission("catalog:publish")).toBe(false);
    expect(await hasPermission("staff:manage")).toBe(false);
    expect(await hasPermission("ai:manage_credentials")).toBe(false);
  });

  it("E: grants exactly 2 permissions for ADMIN_SUPPORT and denies the other 8", async () => {
    const { getVerifiedAuthContext, hasPermission } = await import("@/lib/auth/rbac");

    mockState.dbRows = [
      { roleName: "ADMIN_SUPPORT", permissionName: "support:manage" },
      { roleName: "ADMIN_SUPPORT", permissionName: "support:review_rma" },
    ];

    const context = await getVerifiedAuthContext();
    expect(context.status).toBe("READY");
    if (context.status === "READY") {
      expect(context.roles).toEqual(["ADMIN_SUPPORT"]);
      expect(context.permissions.size).toBe(2);
      expect(context.permissions.has("support:manage")).toBe(true);
      expect(context.permissions.has("support:review_rma")).toBe(true);
    }

    expect(await hasPermission("support:manage")).toBe(true);
    expect(await hasPermission("support:review_rma")).toBe(true);

    // Negative security check
    expect(await hasPermission("catalog:manage")).toBe(false);
    expect(await hasPermission("orders:verify")).toBe(false);
    expect(await hasPermission("staff:manage")).toBe(false);
    expect(await hasPermission("ai:manage_credentials")).toBe(false);
  });

  it("F: grants all canonical permissions explicitly for SUPER_ADMIN via database rows", async () => {
    const { getVerifiedAuthContext, hasPermission, requirePermission } =
      await import("@/lib/auth/rbac");

    mockState.dbRows = CANONICAL_PERMISSIONS.map((perm) => ({
      roleName: "SUPER_ADMIN",
      permissionName: perm,
    }));

    const context = await getVerifiedAuthContext();
    expect(context.status).toBe("READY");
    if (context.status === "READY") {
      expect(context.roles).toEqual(["SUPER_ADMIN"]);
      expect(context.permissions.size).toBe(CANONICAL_PERMISSIONS.length);
    }

    for (const perm of CANONICAL_PERMISSIONS) {
      expect(await hasPermission(perm)).toBe(true);
      await expect(requirePermission(perm)).resolves.toBeDefined();
    }
  });

  it("G: grants zero permissions for CUSTOMER role", async () => {
    const { getVerifiedAuthContext, hasPermission, requirePermission } =
      await import("@/lib/auth/rbac");

    mockState.dbRows = [
      { roleName: "CUSTOMER", permissionName: null }, // No mapped permissions
    ];

    const context = await getVerifiedAuthContext();
    expect(context.status).toBe("READY");
    if (context.status === "READY") {
      expect(context.roles).toEqual(["CUSTOMER"]);
      expect(context.permissions.size).toBe(0);
    }

    for (const perm of CANONICAL_PERMISSIONS) {
      expect(await hasPermission(perm)).toBe(false);
      await expect(requirePermission(perm)).rejects.toThrow(ForbiddenError);
    }
  });

  it("H: computes deterministic union of permissions for multi-role staff", async () => {
    const { getVerifiedAuthContext, getUserPermissions } = await import("@/lib/auth/rbac");

    mockState.dbRows = [
      { roleName: "ADMIN_CATALOG", permissionName: "catalog:manage" },
      { roleName: "ADMIN_CATALOG", permissionName: "catalog:publish" },
      { roleName: "ADMIN_CATALOG", permissionName: "catalog:ai_research" },
      { roleName: "ADMIN_ORDERS", permissionName: "orders:manage" },
      { roleName: "ADMIN_ORDERS", permissionName: "orders:verify" },
    ];

    const context = await getVerifiedAuthContext();
    expect(context.status).toBe("READY");
    if (context.status === "READY") {
      expect(context.roles).toContain("ADMIN_CATALOG");
      expect(context.roles).toContain("ADMIN_ORDERS");
      expect(context.permissions.size).toBe(5);
    }

    const perms = await getUserPermissions();
    expect(perms.size).toBe(5);
    expect(perms.has("catalog:manage")).toBe(true);
    expect(perms.has("orders:verify")).toBe(true);
  });

  it("I & J: hasPermission accurately returns boolean without throwing on denied checks", async () => {
    const { hasPermission } = await import("@/lib/auth/rbac");

    mockState.dbRows = [{ roleName: "ADMIN_CATALOG", permissionName: "catalog:manage" }];

    expect(await hasPermission("catalog:manage")).toBe(true);
    expect(await hasPermission("staff:manage")).toBe(false);
  });

  it("K, L & M: requirePermission guards correctly by returning context or throwing typed errors", async () => {
    const { requirePermission } = await import("@/lib/auth/rbac");

    mockState.dbRows = [{ roleName: "ADMIN_CATALOG", permissionName: "catalog:manage" }];

    // K: Allowed
    const context = await requirePermission("catalog:manage");
    expect(context.status).toBe("READY");
    expect(context.authUserId).toBe("018f0000-0000-7000-8000-000000000001");

    // L: Authenticated-denied
    await expect(requirePermission("orders:verify")).rejects.toThrow(ForbiddenError);

    // M: Unauthenticated
    mockState.verifiedIdentity = { success: false };
    await expect(requirePermission("catalog:manage")).rejects.toThrow(AuthenticationRequiredError);
  });

  it("N: handles RBAC database failure safely and sanitizes error logs completely", async () => {
    const loggerSpy = vi.spyOn(logger, "error");
    const { getVerifiedAuthContext, hasPermission, requirePermission, getUserPermissions } =
      await import("@/lib/auth/rbac");

    mockState.shouldDbThrow = true;
    mockState.thrownDbError = new Error(
      'relation "secret_internal_table" does not exist in DATABASE_URL=postgres://user:pass@127.0.0.1:5432/db'
    );

    const context = await getVerifiedAuthContext();
    expect(context.status).toBe("ERROR");
    if (context.status === "ERROR") {
      expect(context.error).toBe("rbac_resolution_failed");
    }

    // Verify error logging is completely sanitized
    expect(loggerSpy).toHaveBeenCalledTimes(1);
    const loggedPayload = loggerSpy.mock.calls[0]?.[0] as Record<string, unknown>;
    // Only the error's class and code are logged, never its message.
    expect(loggedPayload).toEqual({
      event: "rbac_resolution_failed",
      errorName: "Error",
    });
    // Ensure no driver details, table names, credentials, or auth user IDs were logged
    const loggedString = JSON.stringify(loggedPayload);
    expect(loggedString).not.toContain("secret_internal_table");
    expect(loggedString).not.toContain("DATABASE_URL");
    expect(loggedString).not.toContain("postgres://");
    expect(loggedString).not.toContain("018f0000-0000-7000-8000-000000000001");
    expect(loggedString).not.toContain("staff@gamerperu.com");

    expect(await hasPermission("catalog:manage")).toBe(false);
    await expect(requirePermission("catalog:manage")).rejects.toThrow(
      AuthorizationUnavailableError
    );
    await expect(getUserPermissions()).rejects.toThrow(AuthorizationUnavailableError);
  });

  it("logs the database error code of an RBAC failure so its cause is diagnosable", async () => {
    const loggerSpy = vi.spyOn(logger, "error");
    const { getVerifiedAuthContext } = await import("@/lib/auth/rbac");

    mockState.shouldDbThrow = true;
    mockState.thrownDbError = Object.assign(
      new Error("canceling statement due to statement timeout on secret_internal_table"),
      { name: "PostgresError", code: "57014" }
    );

    const context = await getVerifiedAuthContext();
    expect(context.status).toBe("ERROR");
    const loggedPayload = loggerSpy.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(loggedPayload).toEqual({
      event: "rbac_resolution_failed",
      errorName: "PostgresError",
      errorCode: "57014",
    });
    expect(JSON.stringify(loggedPayload)).not.toContain("secret_internal_table");
  });

  it("O: denies unknown arbitrary permission strings", async () => {
    const { hasPermission, requirePermission } = await import("@/lib/auth/rbac");

    mockState.dbRows = [{ roleName: "SUPER_ADMIN", permissionName: "catalog:manage" }];

    expect(await hasPermission("arbitrary:hack")).toBe(false);
    await expect(requirePermission("arbitrary:hack")).rejects.toThrow(ForbiddenError);
  });

  it("P: proves user_metadata and Google claims cannot derive or escalate RBAC privileges", async () => {
    const { getVerifiedAuthContext, hasPermission } = await import("@/lib/auth/rbac");

    // Attacker token contains forged claims
    mockState.verifiedIdentity = {
      success: true,
      identity: {
        authUserId: "018f0000-0000-7000-8000-000000000001",
        email: "attacker@gmail.com",
        role: "SUPER_ADMIN",
        is_admin: true,
        user_metadata: { role: "SUPER_ADMIN", is_admin: true, permissions: ["staff:manage"] },
        app_metadata: { role: "SUPER_ADMIN", is_admin: true },
      },
    };

    // Database has no user_roles for this user
    mockState.dbRows = [];

    const context = await getVerifiedAuthContext();
    expect(context.status).toBe("READY");
    if (context.status === "READY") {
      expect(context.roles).toEqual([]);
      expect(context.permissions.size).toBe(0);
    }

    expect(await hasPermission("staff:manage")).toBe(false);
    expect(await hasPermission("catalog:manage")).toBe(false);
  });

  it("Q: proves public getUserPermissions takes 0 arguments and handles all auth states correctly", async () => {
    const { getUserPermissions } = await import("@/lib/auth/rbac");
    expect(getUserPermissions.length).toBe(0);

    // 1. READY state
    mockState.dbRows = [{ roleName: "ADMIN_CATALOG", permissionName: "catalog:manage" }];
    const readyPerms = await getUserPermissions();
    expect(readyPerms.size).toBe(1);
    expect(readyPerms.has("catalog:manage")).toBe(true);

    // 2. UNAUTHENTICATED state -> returns empty Set
    mockState.verifiedIdentity = { success: false };
    const unauthPerms = await getUserPermissions();
    expect(unauthPerms.size).toBe(0);

    // 3. ERROR state -> throws AuthorizationUnavailableError
    mockState.verifiedIdentity = {
      success: true,
      identity: {
        authUserId: "018f0000-0000-7000-8000-000000000001",
        email: "staff@gamerperu.com",
      },
    };
    mockState.shouldDbThrow = true;
    await expect(getUserPermissions()).rejects.toThrow(AuthorizationUnavailableError);
  });

  it("R: proves CustomerProfile existence alone grants zero administrative permissions", async () => {
    const { getVerifiedAuthContext, hasPermission } = await import("@/lib/auth/rbac");

    mockState.dbRows = []; // Zero user_roles

    const context = await getVerifiedAuthContext();
    expect(context.status).toBe("READY");
    if (context.status === "READY") {
      expect(context.permissions.size).toBe(0);
    }
    expect(await hasPermission("catalog:manage")).toBe(false);
  });

  it("S: proves Model A missing-permission regression: only explicit DB rows grant capabilities to SUPER_ADMIN", async () => {
    const { getVerifiedAuthContext, hasPermission, requirePermission } =
      await import("@/lib/auth/rbac");

    // User has SUPER_ADMIN, but DB role_permissions is missing 'audit:export'
    const subsetPermissions = CANONICAL_PERMISSIONS.filter((p) => p !== "audit:export");
    mockState.dbRows = subsetPermissions.map((perm) => ({
      roleName: "SUPER_ADMIN",
      permissionName: perm,
    }));

    const context = await getVerifiedAuthContext();
    expect(context.status).toBe("READY");
    if (context.status === "READY") {
      expect(context.roles).toEqual(["SUPER_ADMIN"]);
      expect(context.permissions.size).toBe(subsetPermissions.length);
      expect(context.permissions.has("audit:export")).toBe(false);
    }

    // Granted permissions are allowed
    for (const perm of subsetPermissions) {
      expect(await hasPermission(perm)).toBe(true);
    }

    // Missing 10th is strictly DENIED
    expect(await hasPermission("audit:export")).toBe(false);
    await expect(requirePermission("audit:export")).rejects.toThrow(ForbiddenError);
  });

  it("T: proves database role_permissions explicit rows are the sole capability source and filters unknown strings", async () => {
    const { getVerifiedAuthContext } = await import("@/lib/auth/rbac");

    mockState.dbRows = [
      { roleName: "ADMIN_CATALOG", permissionName: "catalog:manage" },
      { roleName: "ADMIN_CATALOG", permissionName: "unknown_injected_perm" }, // Unknown DB string
    ];

    const context = await getVerifiedAuthContext();
    expect(context.status).toBe("READY");
    if (context.status === "READY") {
      expect(context.permissions.size).toBe(1);
      expect(context.permissions.has("catalog:manage")).toBe(true);
      expect(context.permissions.has("unknown_injected_perm" as PermissionName)).toBe(false);
    }
  });

  it("U: proves unknown role + canonical permission row is completely ignored (fail-closed)", async () => {
    const { getVerifiedAuthContext, hasPermission, requirePermission } =
      await import("@/lib/auth/rbac");

    mockState.dbRows = [{ roleName: "LEGACY_ADMIN", permissionName: "orders:verify" }];

    const context = await getVerifiedAuthContext();
    expect(context.status).toBe("READY");
    if (context.status === "READY") {
      expect(context.roles).toEqual([]);
      expect(context.permissions.size).toBe(0);
    }

    expect(await hasPermission("orders:verify")).toBe(false);
    await expect(requirePermission("orders:verify")).rejects.toThrow(ForbiddenError);
  });

  it("V: proves unknown role + staff:manage permission row is denied", async () => {
    const { getVerifiedAuthContext, hasPermission, requirePermission } =
      await import("@/lib/auth/rbac");

    mockState.dbRows = [{ roleName: "UNKNOWN_SUPERVISOR", permissionName: "staff:manage" }];

    const context = await getVerifiedAuthContext();
    expect(context.status).toBe("READY");
    if (context.status === "READY") {
      expect(context.roles).toEqual([]);
      expect(context.permissions.size).toBe(0);
    }

    expect(await hasPermission("staff:manage")).toBe(false);
    await expect(requirePermission("staff:manage")).rejects.toThrow(ForbiddenError);
  });

  it("W: proves unknown role with several canonical permissions grants zero capabilities", async () => {
    const { getVerifiedAuthContext, getUserPermissions } = await import("@/lib/auth/rbac");

    mockState.dbRows = [
      { roleName: "LEGACY_ADMIN", permissionName: "orders:verify" },
      { roleName: "LEGACY_ADMIN", permissionName: "staff:manage" },
      { roleName: "LEGACY_ADMIN", permissionName: "catalog:publish" },
    ];

    const context = await getVerifiedAuthContext();
    expect(context.status).toBe("READY");
    if (context.status === "READY") {
      expect(context.roles).toEqual([]);
      expect(context.permissions.size).toBe(0);
    }

    const perms = await getUserPermissions();
    expect(perms.size).toBe(0);
  });

  it("X: proves mixed canonical and unknown role rows preserve valid permissions without leakage", async () => {
    const { getVerifiedAuthContext, hasPermission, requirePermission } =
      await import("@/lib/auth/rbac");

    mockState.dbRows = [
      { roleName: "ADMIN_CATALOG", permissionName: "catalog:manage" },
      { roleName: "LEGACY_ADMIN", permissionName: "orders:verify" },
      { roleName: "ADMIN_CATALOG", permissionName: "unknown_arbitrary_perm" },
    ];

    const context = await getVerifiedAuthContext();
    expect(context.status).toBe("READY");
    if (context.status === "READY") {
      expect(context.roles).toEqual(["ADMIN_CATALOG"]);
      expect(context.permissions.size).toBe(1);
      expect(context.permissions.has("catalog:manage")).toBe(true);
      expect(context.permissions.has("orders:verify")).toBe(false);
    }

    expect(await hasPermission("catalog:manage")).toBe(true);
    expect(await hasPermission("orders:verify")).toBe(false);
    await expect(requirePermission("orders:verify")).rejects.toThrow(ForbiddenError);
    expect(await hasPermission("unknown_arbitrary_perm")).toBe(false);
  });

  it("Y: proves CUSTOMER role assigned alongside unknown privileged role cannot be elevated", async () => {
    const { getVerifiedAuthContext, hasPermission, requirePermission } =
      await import("@/lib/auth/rbac");

    mockState.dbRows = [
      { roleName: "CUSTOMER", permissionName: null },
      { roleName: "LEGACY_ADMIN", permissionName: "staff:manage" },
    ];

    const context = await getVerifiedAuthContext();
    expect(context.status).toBe("READY");
    if (context.status === "READY") {
      expect(context.roles).toEqual(["CUSTOMER"]);
      expect(context.permissions.size).toBe(0);
    }

    expect(await hasPermission("staff:manage")).toBe(false);
    await expect(requirePermission("staff:manage")).rejects.toThrow(ForbiddenError);
  });
});
