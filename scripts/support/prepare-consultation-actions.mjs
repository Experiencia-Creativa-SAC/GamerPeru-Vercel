// Run in the support Worker packaging directory, before Wrangler bundles support-entry.mjs.
import { readFile, writeFile, copyFile } from "node:fs/promises";
import { actionMap } from "./consultation-actions.mjs";
const manifest = JSON.parse(await readFile(".next/server/server-reference-manifest.json", "utf8"));
const ids = actionMap(manifest);
await writeFile("consultation-action-ids.json", JSON.stringify(ids));
await copyFile(new URL("./consultation-actions.mjs", import.meta.url), "consultation-actions.mjs");
await copyFile(new URL("./support-entry.mjs", import.meta.url), "support-entry.mjs");
