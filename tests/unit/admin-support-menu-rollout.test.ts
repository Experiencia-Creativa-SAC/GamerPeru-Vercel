import { describe, expect, it } from "vitest";
import { includeSupportMenu } from "@/lib/admin/support-menu-rollout";

describe("support menu rollout", () => {
  const operators = Array.from(
    { length: 100 },
    (_, n) => "8bb892b1-2941-4548-8912-" + n.toString(16).padStart(12, "0")
  );
  it.each([0, 5, 25, 50, 100])("includes the first %i stable cohorts", (stage) => {
    const visible = operators.filter((id) => includeSupportMenu(id, String(stage)));
    expect(visible).toEqual(operators.slice(0, stage));
  });
  it("defaults to off for missing or unsupported settings", () => {
    for (const setting of [undefined, "", "1", "true", "101"]) {
      expect(includeSupportMenu("8bb892b1-2941-4548-8912-000000000000", setting)).toBe(false);
    }
  });
});
