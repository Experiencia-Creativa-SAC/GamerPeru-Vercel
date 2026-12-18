import assert from "node:assert/strict";
import { test } from "node:test";
import { generateRouting, overrideHeader, affinityHeader } from "./server-action-rules.mjs";

const stable = "11111111-1111-4111-8111-111111111111";
const candidate = "22222222-2222-4222-8222-222222222222";
const ids = (count) =>
  Object.fromEntries(
    Array.from({ length: count }, (_, i) => [i.toString(16).padStart(42, "0"), {}])
  );
const deployment = {
  id: "33333333-3333-4333-8333-333333333333",
  versions: [
    { version_id: stable, percentage: 100 },
    { version_id: candidate, percentage: 0 },
  ],
};
const row = (uuid, manifest) => ({ uuid, sha: "c".repeat(40), build: "valid-build", manifest });
const setup = {
  worker: "gamerperu-vercel",
  deployment,
  versions: [
    row(stable, { node: ids(118) }),
    row(candidate, {
      node: Object.fromEntries(Object.keys(ids(121)).map((id) => ["f" + id.slice(1), {}])),
    }),
  ],
};
test("sanitizes client-selected versions and emits compact, method- and origin-scoped overrides", () => {
  const plan = generateRouting(setup);
  assert.equal(plan.rules.length, 5);
  const headers = plan.rules[0].action_parameters.headers;
  assert.equal(headers[overrideHeader].operation, "remove");
  assert.equal(headers[affinityHeader].operation, "remove");
  for (const rule of plan.rules.slice(1)) {
    assert(rule.expression.length <= 4096);
    assert(rule.expression.includes('http.request.method eq "POST"'));
    assert(rule.expression.includes('len(http.request.headers["next-action"]) eq 1'));
    assert(rule.expression.includes("https://www.gamerperu.com"));
  }
});
test("a retired version cannot be selected and even a zero-percent version must be active", () => {
  const plan = generateRouting({ ...setup, revoked: [candidate] });
  assert.equal(plan.approved.length, 1);
  assert(!JSON.stringify(plan.rules).includes(candidate));
  assert.throws(
    () =>
      generateRouting({
        ...setup,
        deployment: { ...deployment, versions: [deployment.versions[0]] },
      }),
    /inactive/
  );
});
test("ambiguous manifests and unverified test markers fail closed", () => {
  assert.throws(
    () =>
      generateRouting({
        ...setup,
        versions: [setup.versions[0], { ...setup.versions[0], uuid: candidate }],
      }),
    /same Action/
  );
  assert.throws(() => generateRouting({ ...setup, testMarker: "ignored" }), /test marker/);
  const plan = generateRouting({ ...setup, testMarker: "1".repeat(32) });
  assert(plan.rules[1].expression.includes('len(http.request.headers["x-gp-release-probe"]) eq 1'));
});
