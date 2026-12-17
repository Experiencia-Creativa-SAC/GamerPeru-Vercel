import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const overrideHeader = "cloudflare-workers-version-overrides";
export const affinityHeader = "cloudflare-workers-version-key";
export const rulePrefix = "gp_next_action_";
const hosts = ["gamerperu.com", "www.gamerperu.com"];
const hostFilter = 'http.host in {"gamerperu.com" "www.gamerperu.com"}';
const sameOrigin = hosts
  .map(
    (host) =>
      '(http.host eq "' +
      host +
      '" and http.request.headers["origin"][0] eq "https://' +
      host +
      '")'
  )
  .join(" or ");
const actionHeader = 'http.request.headers["next-action"]';
const actionFilter = [
  hostFilter,
  "ssl",
  'http.request.method eq "POST"',
  'http.request.uri.path ne "/api"',
  'http.request.uri.path ne "/_next"',
  'not starts_with(http.request.uri.path, "/api/")',
  'not starts_with(http.request.uri.path, "/_next/")',
  "len(" + actionHeader + ") eq 1",
  'len(http.request.headers["origin"]) eq 1',
  "(" + sameOrigin + ")",
].join(" and ");
const isUuid = (value) =>
  typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);

function partition(ids, prefix, limit) {
  const groups = [];
  let group = [];
  for (const id of ids) {
    if ((prefix + [...group, '"' + id + '"'].join(" ") + "})").length > limit) {
      if (!group.length) throw Error("Action set does not fit in a Cloudflare expression");
      groups.push(group);
      group = [];
    }
    group.push('"' + id + '"');
  }
  if (group.length) groups.push(group);
  return groups;
}
export function generateRouting({ worker, deployment, versions, testMarker, revoked = [] }) {
  if (worker !== "gamerperu-vercel") throw Error("Unexpected Worker");
  if (!isUuid(deployment?.id) || !Array.isArray(deployment.versions))
    throw Error("A verified active deployment is required");
  if (testMarker != null && !/^[a-f0-9]{32}$/.test(testMarker)) throw Error("Invalid test marker");
  if (!Array.isArray(versions) || versions.length > 2)
    throw Error("Provide authorized manifests for at most two versions");
  const resident = new Set(deployment.versions.map((row) => row.version_id));
  const selection = new Set(versions.map((row) => row.uuid));
  if (selection.size !== versions.length) throw Error("Duplicate authorized UUID");
  const owners = new Map();
  const approved = [];
  for (const { uuid, sha, manifest, build } of versions) {
    if (
      !isUuid(uuid) ||
      !resident.has(uuid) ||
      !/^[a-f0-9]{40}$/.test(sha) ||
      !/^[\w-]+$/.test(build)
    )
      throw Error("Invalid or inactive manifest identity");
    if (revoked.includes(uuid)) continue;
    const ids = [
      ...new Set(Object.keys(manifest?.node ?? {}).concat(Object.keys(manifest?.edge ?? {}))),
    ].sort();
    if (!ids.length) throw Error("Server Actions manifest is empty");
    approved.push({ uuid, sha, build, actions: ids.length });
    for (const id of ids) {
      if (!/^[a-f0-9]{42}$/.test(id)) throw Error("Unknown Next.js Action identifier format");
      if (owners.has(id))
        throw Error(
          "Two active manifests claim the same Action; resolve the conflict before publishing"
        );
      owners.set(id, uuid);
    }
  }
  const makeRule = (ref, expression, headers) => ({
    ref: rulePrefix + ref,
    description: rulePrefix + ref,
    expression,
    action: "rewrite",
    enabled: true,
    action_parameters: { headers },
  });
  const rules = [
    makeRule("sanitize", "(" + hostFilter + ")", {
      [overrideHeader]: { operation: "remove" },
      [affinityHeader]: { operation: "remove" },
    }),
  ];
  const probe = testMarker
    ? ' and len(http.request.headers["x-gp-release-probe"]) eq 1 and http.request.headers["x-gp-release-probe"][0] eq "' +
      testMarker +
      '"'
    : "";
  for (const [index, variant] of approved.entries()) {
    const prefix = "(" + actionFilter + probe + " and " + actionHeader + "[0] in {";
    const groups = partition(
      [...owners].filter(([, uuid]) => uuid === variant.uuid).map(([id]) => id),
      prefix,
      4096
    );
    for (const [chunk, ids] of groups.entries()) {
      rules.push(
        makeRule("owner_" + index + "_" + chunk, prefix + ids.join(" ") + "})", {
          [overrideHeader]: { operation: "set", value: worker + '="' + variant.uuid + '"' },
        })
      );
    }
  }
  if (rules.length > 10)
    throw Error("The generated rules exceed the zone's documented Free-plan limit");
  return {
    worker,
    deployment: deployment.id,
    approved,
    revoked,
    scopedTest: Boolean(testMarker),
    rules,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [input, output] = process.argv.slice(2);
  if (!input || !output)
    throw Error("Usage: node server-action-rules.mjs <verified-deployment.json> <output.json>");
  const config = JSON.parse(readFileSync(input, "utf8").replace(/^\uFEFF/, ""));
  config.versions = config.versions.map((entry) => ({
    ...entry,
    manifest: JSON.parse(readFileSync(entry.manifestPath, "utf8")),
  }));
  const generated = generateRouting(config);
  writeFileSync(output, JSON.stringify(generated, null, 2) + "\n");
  console.log(
    JSON.stringify({
      rules: generated.rules.length,
      approved: generated.approved,
      scopedTest: generated.scopedTest,
    })
  );
}
