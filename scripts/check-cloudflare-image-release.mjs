import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const worker = "gamerperu-vercel";
const zone = "gamerperu.com";
const versionPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function assertImageSafeVersion(version, id, commit) {
  if (version?.id !== id || !Array.isArray(version?.resources?.bindings)) {
    throw new Error("Cloudflare did not return the candidate version's binding list.");
  }
  if (
    version.resources.bindings.some(
      ({ name, type }) =>
        name?.toLowerCase() === "images" || ["images", "media"].includes(type?.toLowerCase())
    )
  ) {
    throw new Error("The version has a prohibited transformation binding.");
  }
  if (version.annotations?.["workers/tag"] !== commit) {
    throw new Error("The version tag differs from the reviewed Git commit.");
  }
}

export async function checkImageRelease(get, account, version, commit) {
  if (
    !/^[a-f0-9]{32}$/i.test(account) ||
    !versionPattern.test(version) ||
    !/^[a-f0-9]{40}$/i.test(commit)
  ) {
    throw new Error("Expected account ID, version UUID and full reviewed Git commit SHA.");
  }
  const accountPath = `/accounts/${account}`;
  const scriptPath = `${accountPath}/workers/scripts/${worker}`;
  const candidate = await get(`${scriptPath}/versions/${version}`);
  assertImageSafeVersion(candidate, version, commit);
  const zones = await get(`/zones?name=${zone}&account.id=${account}`);
  const zoneId = zones?.find(({ name }) => name === zone)?.id;
  if (!zoneId) throw new Error("Cloudflare did not return the GamerPerú zone.");
  const [zoneSetting, workerSetting, subdomain] = await Promise.all([
    get(`/zones/${zoneId}/settings/transformations`),
    get(`${accountPath}/settings/transformations/workers/${worker}`),
    get(`${scriptPath}/subdomain`),
  ]);
  if (zoneSetting?.value !== "off" || workerSetting?.enabled !== false) {
    throw new Error("The zone and Worker must explicitly report URL transformations off.");
  }
  if (subdomain?.previews_enabled !== false) {
    throw new Error("Disable public Worker version URLs before promoting this version.");
  }
}

async function main() {
  const { CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN } = process.env;
  if (!CLOUDFLARE_ACCOUNT_ID || !CLOUDFLARE_API_TOKEN) {
    throw new Error("Provide an account ID and a read-only Cloudflare API token.");
  }
  const args = process.argv.slice(2);
  const promote = args[0] === "--promote";
  const [version, commit] = promote ? args.slice(1) : args;
  await checkImageRelease(
    async (path) => {
      const response = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
        headers: { Authorization: `Bearer ${CLOUDFLARE_API_TOKEN}` },
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) {
        throw new Error(`Cloudflare could not verify the release (${response.status}, ${path}).`);
      }
      const envelope = await response.json();
      if (envelope.success !== true) throw new Error("Cloudflare returned an unverifiable result.");
      return envelope.result;
    },
    CLOUDFLARE_ACCOUNT_ID,
    version ?? "",
    commit ?? ""
  );
  console.log(`Cloudflare image release check passed for ${version} at ${commit}.`);
  if (promote) {
    const { CLOUDFLARE_RELEASE_TOKEN, ...env } = process.env;
    if (!CLOUDFLARE_RELEASE_TOKEN) {
      throw new Error("Promotion requires the authorized Cloudflare release token.");
    }
    const wrangler = fileURLToPath(
      new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url)
    );
    const release = spawnSync(
      process.execPath,
      [wrangler, "versions", "deploy", `${version}@100%`, "--name", worker],
      { stdio: "inherit", env: { ...env, CLOUDFLARE_API_TOKEN: CLOUDFLARE_RELEASE_TOKEN } }
    );
    if (release.error) throw release.error;
    process.exitCode = release.status ?? 1;
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
