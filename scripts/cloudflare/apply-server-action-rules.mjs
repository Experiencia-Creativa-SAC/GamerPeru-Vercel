import { readFileSync, writeFileSync } from "node:fs";
import {
  generateRouting,
  overrideHeader,
  affinityHeader,
  rulePrefix,
} from "./server-action-rules.mjs";

const [configFile, receiptFile, revokedUuid] = process.argv.slice(2);
if (!configFile || !receiptFile) {
  throw Error(
    "Usage: node apply-server-action-rules.mjs <release-config> <receipt> [uuid-to-retire]"
  );
}
const config = JSON.parse(readFileSync(configFile, "utf8").replace(/^\uFEFF/, ""));
if (
  !/^[0-9a-f]{32}$/.test(config.zoneId) ||
  !/^[0-9a-f]{32}$/.test(config.accountId) ||
  config.worker !== "gamerperu-vercel"
)
  throw Error("Invalid release configuration");
const zoneToken = process.env.GP_ZONE_TRANSFORMS_TOKEN;
const workerToken = process.env.GP_WORKERS_TOKEN;
if (!zoneToken || !workerToken)
  throw Error("Supply separate Zone Transform Rules and Workers API credentials");
const api = "https://api.cloudflare.com/client/v4";
const account = "/accounts/" + config.accountId;
const worker = account + "/workers/scripts/" + config.worker;
const deployments = worker + "/deployments";
const endpoint =
  "/zones/" + config.zoneId + "/rulesets/phases/http_request_late_transform/entrypoint";

async function call(pathname, token, { method = "GET", body, allowNotFound = false } = {}) {
  const response = await fetch(api + pathname, {
    method,
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(18000),
  });
  if (response.status === 404 && allowNotFound) return null;
  const payload = await response.json();
  if (!response.ok || !payload.success) {
    const codes = payload.errors?.map((error) => error.code).filter(Boolean) ?? [];
    throw Error(
      "Cloudflare " +
        method +
        " rejected " +
        pathname +
        " (" +
        response.status +
        " " +
        codes.join(",") +
        ")"
    );
  }
  return payload.result;
}
const latest = async () => (await call(deployments, workerToken)).deployments[0];
const getRules = () => call(endpoint, zoneToken, { allowNotFound: true });
function preserveUnmanaged(before) {
  return (before?.rules ?? [])
    .filter((rule) => !(rule.ref ?? rule.description ?? "").startsWith(rulePrefix))
    .map((rule) => {
      const names = Object.keys(rule.action_parameters?.headers ?? {}).map((name) =>
        name.toLowerCase()
      );
      if (names.includes(overrideHeader) || names.includes(affinityHeader))
        throw Error("An unmanaged rule modifies Worker selection");
      const keys = [
        "id",
        "ref",
        "description",
        "action",
        "expression",
        "enabled",
        "action_parameters",
      ];
      return Object.fromEntries(
        keys.filter((key) => rule[key] !== undefined).map((key) => [key, rule[key]])
      );
    });
}
async function confirmVersion(variant) {
  if (!/^[a-f0-9-]{36}$/i.test(variant.uuid)) throw Error("Invalid Worker UUID");
  const remote = await call(worker + "/versions/" + variant.uuid, workerToken);
  if (
    remote.id !== variant.uuid ||
    remote.annotations?.["workers/tag"] !== variant.sha ||
    remote.metadata?.has_preview !== false ||
    !Array.isArray(remote.resources?.bindings) ||
    remote.resources.bindings.some(
      (binding) => binding.name === "IMAGES" || ["images", "media"].includes(binding.type)
    )
  ) {
    throw Error("Worker identity or bindings do not match the approved record");
  }
}
let initial = await latest();
if (config.expectedDeployment && initial.id !== config.expectedDeployment)
  throw Error("Production deployment changed");
const [subdomain, transform] = await Promise.all([
  call(worker + "/subdomain", workerToken),
  call(account + "/settings/transformations/workers/" + config.worker, workerToken),
]);
if (
  subdomain.enabled !== false ||
  subdomain.previews_enabled !== false ||
  transform.enabled !== false
) {
  throw Error("Direct Worker URL, previews, and URL transformations must remain disabled");
}
const all = await Promise.all(
  config.versions.map(async (variant) => {
    await confirmVersion(variant);
    return { ...variant, manifest: JSON.parse(readFileSync(variant.manifestPath, "utf8")) };
  })
);
const existing = await getRules();
const unmanaged = preserveUnmanaged(existing);
let current = initial;
let allowed = all;
if (revokedUuid) {
  const fallback = all.find((variant) => variant.uuid === config.safeStable);
  if (
    !fallback ||
    fallback.uuid === revokedUuid ||
    !initial.versions.some((row) => row.version_id === fallback.uuid) ||
    !initial.versions.some((row) => row.version_id === revokedUuid) ||
    !all.some((row) => row.uuid === revokedUuid)
  )
    throw Error("Unsafe rollback targets");
  if ((await latest()).id !== initial.id) throw Error("Production deployment changed");
  const rollback = await call(deployments, workerToken, {
    method: "POST",
    body: {
      strategy: "percentage",
      versions: [{ version_id: fallback.uuid, percentage: 100 }],
      annotations: { "workers/message": "Retiro de seguridad de versión incompatible" },
    },
  });
  current = await latest();
  if (
    current.id !== rollback.id ||
    current.versions.length !== 1 ||
    current.versions[0].version_id !== fallback.uuid ||
    current.versions[0].percentage !== 100
  ) {
    throw Error("Could not confirm removal from active deployment");
  }
  allowed = [fallback];
}
const generated = generateRouting({
  worker: config.worker,
  deployment: current,
  versions: allowed,
  testMarker: revokedUuid ? undefined : config.testMarker,
  revoked: revokedUuid ? [revokedUuid] : [],
});
const desired = [...unmanaged, ...generated.rules];
if (desired.filter((rule) => rule.enabled !== false).length > 10)
  throw Error("Active rule allowance exceeded");
if ((await latest()).id !== current.id || (await getRules())?.version !== existing?.version) {
  throw Error("Deployment or zone rules changed before the update");
}
const result = await call(endpoint, zoneToken, { method: "PUT", body: { rules: desired } });
const verified = await getRules();
if (result.id !== verified.id || result.version !== verified.version)
  throw Error("Could not verify the ruleset update");
const effective = verified.rules.filter((rule) =>
  (rule.ref ?? rule.description ?? "").startsWith(rulePrefix)
);
if (
  effective.length !== generated.rules.length ||
  effective.some((rule, index) => {
    const expected = generated.rules[index];
    const hd = rule.action_parameters.headers,
      expectedHeaders = expected.action_parameters.headers;
    return (
      rule.expression !== expected.expression ||
      rule.action !== expected.action ||
      rule.enabled === false ||
      Object.keys(hd).length !== Object.keys(expectedHeaders).length ||
      Object.entries(expectedHeaders).some(
        ([name, v]) => hd[name]?.operation !== v.operation || hd[name]?.value !== v.value
      )
    );
  })
)
  throw Error("Cloudflare returned a different effective rule set");
const receipt = {
  at: new Date().toISOString(),
  deployment: current.id,
  versions: current.versions,
  ruleset: verified.id,
  rulesetVersion: verified.version,
  managedRules: effective.length,
  authorized: generated.approved,
  revoked: revokedUuid ?? null,
};
writeFileSync(receiptFile, JSON.stringify(receipt, null, 2) + "\n");
console.log(JSON.stringify(receipt));
