import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

const transformation =
  /\/cdn-cgi\/(?:image|media)\b|\b(?:imagedelivery\.net|cloudflareimages\.com|api\.cloudflare\.com[^\s"'`]*\/images\/v[12])\b/i;

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = join(dir, entry.name);
    return entry.isDirectory() ? walk(file) : [file];
  });
}

function checkImages(config, file) {
  const images = config.images;
  if (
    images?.url_transformations?.enabled !== false ||
    (images !== undefined &&
      (images?.url_transformations?.enabled !== false ||
        Object.keys(images).some((key) => key !== "url_transformations"))) ||
    config.preview_urls !== false ||
    config.media !== undefined ||
    config.previews?.images !== undefined ||
    config.previews?.media !== undefined ||
    /"(?:binding|name)"\s*:\s*"IMAGES"|"type"\s*:\s*"images"/i.test(JSON.stringify(config))
  ) {
    throw new Error(
      `${file}: disable Images bindings, URL transformations and public version URLs.`
    );
  }
  for (const [name, env] of Object.entries(config.env ?? {}))
    checkImages(env, `${file} env.${name}`);
}

function checkCode(file) {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true
  );
  function visit(node) {
    if (
      ((ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) &&
        transformation.test(node.text)) ||
      (ts.isPropertyAccessExpression(node) &&
        (node.name.text === "IMAGES" ||
          (node.name.text === "image" && node.expression.getText(source).endsWith("cf")))) ||
      (ts.isElementAccessExpression(node) &&
        ts.isStringLiteralLike(node.argumentExpression) &&
        (node.argumentExpression.text === "IMAGES" ||
          (node.argumentExpression.text === "image" &&
            node.expression.getText(source).endsWith("cf")))) ||
      (ts.isPropertyAssignment(node) &&
        node.name.getText(source).replace(/["']/g, "") === "cf" &&
        ts.isObjectLiteralExpression(node.initializer) &&
        node.initializer.properties.some(
          (property) => property.name?.getText(source).replace(/["']/g, "") === "image"
        ))
    ) {
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      throw new Error(`${file}:${line}: a Cloudflare transformation is not allowed.`);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}

if (!existsSync("wrangler.jsonc")) throw new Error("Missing production Wrangler configuration.");
for (const file of readdirSync(".")) {
  if (/^wrangler(?:\.[\w-]+)?\.(?:jsonc?|toml)$/i.test(file)) {
    if (file.endsWith(".toml"))
      throw new Error(`${file}: use audited Wrangler JSONC configuration.`);
    const { config, error } = ts.parseConfigFileTextToJson(file, readFileSync(file, "utf8"));
    if (error || !config) throw new Error(`${file}: invalid Wrangler configuration.`);
    checkImages(config, file);
  }
  if (/^cloudflare\.config\./i.test(file))
    throw new Error(`${file}: use audited Wrangler configuration.`);
}

const self = join("scripts", "check-image-safety.mjs");
for (const file of [...walk("src"), ...walk("public")]) {
  if (/\.(?:css|svg|html)$/i.test(file) && transformation.test(readFileSync(file, "utf8"))) {
    throw new Error(`${file}: a Cloudflare transformation is not allowed.`);
  }
}
for (const file of [
  "next.config.ts",
  "open-next.config.ts",
  "image-worker.mjs",
  ...walk("src"),
  ...walk("scripts"),
]) {
  if (file !== self && /\.[cm]?[jt]sx?$/.test(file) && existsSync(file)) checkCode(file);
}
console.log("Cloudflare Images safety checks passed.");
